import { mutation, query } from "./_generated/server";
import { v } from "convex/values";
import { auth } from "./auth";

// ============================================
// Subtask CRUD Operations
// ============================================

/**
 * Create a new subtask for a reminder
 */
export const create = mutation({
    args: {
        reminderId: v.id("reminders"),
        title: v.string(),
    },
    handler: async (ctx, args) => {
        const userId = await auth.getUserId(ctx);
        if (!userId) throw new Error("Unauthorized");

        // Verify reminder ownership
        const reminder = await ctx.db.get(args.reminderId);
        if (!reminder || reminder.userId !== userId || reminder.isDeleted) {
            throw new Error("Reminder not found");
        }

        // Get the current max sort order for this reminder's subtasks
        const existingSubtasks = await ctx.db
            .query("subtasks")
            .withIndex("by_reminder", (q) => q.eq("reminderId", args.reminderId))
            .collect();

        const maxSortOrder = existingSubtasks.length > 0
            ? Math.max(...existingSubtasks.map((s) => s.sortOrder))
            : -1;

        const id = await ctx.db.insert("subtasks", {
            reminderId: args.reminderId,
            title: args.title,
            isCompleted: false,
            sortOrder: maxSortOrder + 1,
            createdAt: Date.now(),
            updatedAt: Date.now(),
        });
        return id;
    },
});

/**
 * Update subtask title
 */
export const update = mutation({
    args: {
        id: v.id("subtasks"),
        title: v.string(),
    },
    handler: async (ctx, args) => {
        const userId = await auth.getUserId(ctx);
        if (!userId) throw new Error("Unauthorized");

        const subtask = await ctx.db.get(args.id);
        if (!subtask) throw new Error("Subtask not found");

        // Verify ownership through parent reminder
        const reminder = await ctx.db.get(subtask.reminderId);
        if (!reminder || reminder.userId !== userId) {
            throw new Error("Unauthorized");
        }

        await ctx.db.patch(args.id, {
            title: args.title,
            updatedAt: Date.now(),
        });
        return args.id;
    },
});

/**
 * Toggle subtask completion status
 */
export const toggleComplete = mutation({
    args: { id: v.id("subtasks") },
    handler: async (ctx, args) => {
        const userId = await auth.getUserId(ctx);
        if (!userId) throw new Error("Unauthorized");

        const subtask = await ctx.db.get(args.id);
        if (!subtask) throw new Error("Subtask not found");

        // Verify ownership through parent reminder
        const reminder = await ctx.db.get(subtask.reminderId);
        if (!reminder || reminder.userId !== userId) {
            throw new Error("Unauthorized");
        }

        const isCompleted = !subtask.isCompleted;
        await ctx.db.patch(args.id, {
            isCompleted,
            completedAt: isCompleted ? Date.now() : undefined,
            updatedAt: Date.now(),
        });
        return { id: args.id, isCompleted };
    },
});

/**
 * Delete a subtask (hard delete)
 */
export const deleteSubtask = mutation({
    args: { id: v.id("subtasks") },
    handler: async (ctx, args) => {
        const userId = await auth.getUserId(ctx);
        if (!userId) throw new Error("Unauthorized");

        const subtask = await ctx.db.get(args.id);
        if (!subtask) throw new Error("Subtask not found");

        // Verify ownership through parent reminder
        const reminder = await ctx.db.get(subtask.reminderId);
        if (!reminder || reminder.userId !== userId) {
            throw new Error("Unauthorized");
        }

        await ctx.db.delete(args.id);
    },
});

/**
 * Get all subtasks for a reminder
 */
export const getByReminder = query({
    args: { reminderId: v.id("reminders") },
    handler: async (ctx, args) => {
        const userId = await auth.getUserId(ctx);
        if (!userId) return [];

        // Verify reminder ownership
        const reminder = await ctx.db.get(args.reminderId);
        if (!reminder || reminder.userId !== userId) {
            return [];
        }

        return await ctx.db
            .query("subtasks")
            .withIndex("by_reminder_order", (q) => q.eq("reminderId", args.reminderId))
            .collect();
    },
});

/**
 * Reorder subtasks for a reminder
 */
export const reorder = mutation({
    args: {
        reminderId: v.id("reminders"),
        subtaskIds: v.array(v.id("subtasks")),
    },
    handler: async (ctx, args) => {
        const userId = await auth.getUserId(ctx);
        if (!userId) throw new Error("Unauthorized");

        // Verify reminder ownership
        const reminder = await ctx.db.get(args.reminderId);
        if (!reminder || reminder.userId !== userId) {
            throw new Error("Reminder not found");
        }

        // Update sort order for each subtask
        for (let i = 0; i < args.subtaskIds.length; i++) {
            const subtask = await ctx.db.get(args.subtaskIds[i]);
            if (subtask && subtask.reminderId === args.reminderId) {
                await ctx.db.patch(args.subtaskIds[i], {
                    sortOrder: i,
                    updatedAt: Date.now(),
                });
            }
        }
    },
});

/**
 * Mark all subtasks as complete or incomplete
 */
export const bulkToggle = mutation({
    args: {
        reminderId: v.id("reminders"),
        isCompleted: v.boolean(),
    },
    handler: async (ctx, args) => {
        const userId = await auth.getUserId(ctx);
        if (!userId) throw new Error("Unauthorized");

        // Verify reminder ownership
        const reminder = await ctx.db.get(args.reminderId);
        if (!reminder || reminder.userId !== userId) {
            throw new Error("Reminder not found");
        }

        const subtasks = await ctx.db
            .query("subtasks")
            .withIndex("by_reminder", (q) => q.eq("reminderId", args.reminderId))
            .collect();

        for (const subtask of subtasks) {
            await ctx.db.patch(subtask._id, {
                isCompleted: args.isCompleted,
                completedAt: args.isCompleted ? Date.now() : undefined,
                updatedAt: Date.now(),
            });
        }

        return { count: subtasks.length };
    },
});
