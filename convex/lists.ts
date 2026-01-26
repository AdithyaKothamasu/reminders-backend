import { mutation, query } from "./_generated/server";
import { v } from "convex/values";
import { auth } from "./auth";

export const create = mutation({
    args: {
        name: v.string(),
        color: v.optional(v.string()),
        isDefault: v.boolean(),
    },
    handler: async (ctx, args) => {
        const userId = await auth.getUserId(ctx);
        if (!userId) throw new Error("Unauthorized");

        const id = await ctx.db.insert("lists", {
            userId,
            name: args.name,
            color: args.color,
            isDefault: args.isDefault,
            isDeleted: false,
            createdAt: Date.now(),
            updatedAt: Date.now(),
        });
        return id;
    },
});

export const update = mutation({
    args: {
        id: v.id("lists"),
        name: v.string(),
        color: v.optional(v.string()),
        updatedAt: v.number(),
    },
    handler: async (ctx, args) => {
        const userId = await auth.getUserId(ctx);
        if (!userId) throw new Error("Unauthorized");

        const list = await ctx.db.get(args.id);
        if (!list || list.userId !== userId) throw new Error("Unauthorized");

        if (args.updatedAt <= list.updatedAt) {
            return list._id;
        }

        await ctx.db.patch(args.id, {
            name: args.name,
            color: args.color,
            updatedAt: args.updatedAt
        });
        return args.id;
    }
});

export const deleteList = mutation({
    args: { id: v.id("lists") },
    handler: async (ctx, args) => {
        const userId = await auth.getUserId(ctx);
        if (!userId) throw new Error("Unauthorized");

        const list = await ctx.db.get(args.id);
        if (!list || list.userId !== userId) throw new Error("Unauthorized");

        // Check if default list? If we treat isDefault=true as special.
        if (list.isDefault) throw new Error("Cannot delete default list");

        await ctx.db.patch(args.id, {
            isDeleted: true,
            updatedAt: Date.now()
        });

        // Move reminders to inbox by unsetting listId
        const reminders = await ctx.db
            .query("reminders")
            .withIndex("by_user_list", q => q.eq("userId", userId).eq("listId", args.id))
            .collect();

        for (const r of reminders) {
            await ctx.db.patch(r._id, {
                listId: undefined,
                updatedAt: Date.now()
            });
        }
    }
});

export const getByUser = query({
    args: {},
    handler: async (ctx) => {
        const userId = await auth.getUserId(ctx);
        if (!userId) return [];

        return await ctx.db
            .query("lists")
            .withIndex("by_user_active", (q) => q.eq("userId", userId).eq("isDeleted", false))
            .collect();
    },
});

export const getById = query({
    args: { id: v.id("lists") },
    handler: async (ctx, args) => {
        const userId = await auth.getUserId(ctx);
        if (!userId) return null;

        const list = await ctx.db.get(args.id);
        if (!list || list.userId !== userId) return null;
        return list;
    },
});
