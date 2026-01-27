import { mutation, query } from "./_generated/server";
import { v } from "convex/values";
import { auth } from "./auth";

// Shared validation fields
const reminderFields = {
    title: v.string(),
    notes: v.optional(v.string()),
    listId: v.optional(v.id("lists")),
    dueAt: v.optional(v.number()),
    timezone: v.string(), // e.g. "Asia/Kolkata"
    isRecurring: v.boolean(),
    recurrenceRule: v.optional(v.string()),
    priority: v.union(
        v.literal("low"),
        v.literal("medium"),
        v.literal("high"),
        v.literal("urgent")
    ),
    isCompleted: v.boolean(),
    completedAt: v.optional(v.number()),
    clientId: v.string(), // Client-side UUID for sync
    updatedAt: v.number(), // For LWW
    isDeleted: v.optional(v.boolean()),
};

export const create = mutation({
    args: { ...reminderFields },
    handler: async (ctx, args) => {
        const userId = await auth.getUserId(ctx);
        if (!userId) throw new Error("Unauthorized");

        // Idempotency check using clientId
        const existing = await ctx.db
            .query("reminders")
            .withIndex("by_client_id", (q) => q.eq("clientId", args.clientId))
            .first();

        if (existing) {
            if (existing.userId !== userId) throw new Error("Unauthorized collision");
            return existing._id;
        }

        const id = await ctx.db.insert("reminders", {
            ...args,
            userId,
            isDeleted: false,
            createdAt: Date.now(),
        });

        return id;
    },
});

export const update = mutation({
    args: {
        id: v.id("reminders"),
        ...reminderFields,
    },
    handler: async (ctx, args) => {
        const userId = await auth.getUserId(ctx);
        if (!userId) throw new Error("Unauthorized");

        const existing = await ctx.db.get(args.id);
        if (!existing) throw new Error("Reminder not found");
        if (existing.userId !== userId) throw new Error("Unauthorized");

        // Last-Write-Wins Check
        if (args.updatedAt <= existing.updatedAt) {
            return existing._id;
        }

        const { id, ...updates } = args;
        await ctx.db.patch(id, updates);

        return id;
    },
});

export const deleteReminder = mutation({
    args: { id: v.id("reminders") },
    handler: async (ctx, args) => {
        const userId = await auth.getUserId(ctx);
        if (!userId) throw new Error("Unauthorized");

        const existing = await ctx.db.get(args.id);
        if (!existing) return;
        if (existing.userId !== userId) throw new Error("Unauthorized");

        // Soft delete
        await ctx.db.patch(args.id, {
            isDeleted: true,
            updatedAt: Date.now()
        });
    },
});

export const getByUser = query({
    args: {},
    handler: async (ctx) => {
        const userId = await auth.getUserId(ctx);
        if (!userId) return [];

        return await ctx.db
            .query("reminders")
            .withIndex("by_user_active", (q) => q.eq("userId", userId).eq("isDeleted", false))
            .collect();
    },
});

export const getById = query({
    args: { id: v.id("reminders") },
    handler: async (ctx, args) => {
        const userId = await auth.getUserId(ctx);
        if (!userId) return null;

        const reminder = await ctx.db.get(args.id);
        if (!reminder || reminder.userId !== userId) return null;
        return reminder;
    },
});

export const getByList = query({
    args: { listId: v.id("lists") },
    handler: async (ctx, args) => {
        const userId = await auth.getUserId(ctx);
        if (!userId) return [];

        return await ctx.db
            .query("reminders")
            .withIndex("by_user_list", (q) => q.eq("userId", userId).eq("listId", args.listId))
            .collect();
    },
});
