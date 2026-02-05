import { mutation, query } from "./_generated/server";
import { v } from "convex/values";
import { auth } from "./auth";
import { recurrenceValidator, calculateNextOccurrence, isRecurrenceComplete } from "./recurrence";

// Shared validation fields
const reminderFields = {
    title: v.string(),
    notes: v.optional(v.string()),
    listId: v.optional(v.id("lists")),
    dueAt: v.optional(v.number()),
    timezone: v.string(), // e.g. "Asia/Kolkata"
    recurrence: v.optional(recurrenceValidator),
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

// Subtask input validator for atomic creation
const subtaskInputValidator = v.object({
    title: v.string(),
    isCompleted: v.optional(v.boolean()),
});

export const create = mutation({
    args: {
        ...reminderFields,
        subtasks: v.optional(v.array(subtaskInputValidator)),
    },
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

        const { subtasks, ...reminderData } = args;
        const id = await ctx.db.insert("reminders", {
            ...reminderData,
            userId,
            isDeleted: false,
            createdAt: Date.now(),
        });

        // Create subtasks atomically in the same transaction
        if (subtasks && subtasks.length > 0) {
            for (let i = 0; i < subtasks.length; i++) {
                await ctx.db.insert("subtasks", {
                    reminderId: id,
                    title: subtasks[i].title,
                    isCompleted: subtasks[i].isCompleted ?? false,
                    sortOrder: i,
                    createdAt: Date.now(),
                    updatedAt: Date.now(),
                });
            }
        }

        return id;
    },
});

export const update = mutation({
    args: {
        id: v.id("reminders"),
        ...reminderFields,
        subtasks: v.optional(v.array(subtaskInputValidator)),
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

        const { id, subtasks, ...updates } = args;
        await ctx.db.patch(id, updates);

        // Sync subtasks if provided (replace all existing subtasks)
        if (subtasks !== undefined) {
            // Delete existing subtasks
            const existingSubtasks = await ctx.db
                .query("subtasks")
                .withIndex("by_reminder", (q) => q.eq("reminderId", id))
                .collect();
            for (const subtask of existingSubtasks) {
                await ctx.db.delete(subtask._id);
            }

            // Create new subtasks
            for (let i = 0; i < subtasks.length; i++) {
                await ctx.db.insert("subtasks", {
                    reminderId: id,
                    title: subtasks[i].title,
                    isCompleted: subtasks[i].isCompleted ?? false,
                    sortOrder: i,
                    createdAt: Date.now(),
                    updatedAt: Date.now(),
                });
            }
        }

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

        // Delete all subtasks for this reminder
        const subtasks = await ctx.db
            .query("subtasks")
            .withIndex("by_reminder", (q) => q.eq("reminderId", args.id))
            .collect();
        for (const subtask of subtasks) {
            await ctx.db.delete(subtask._id);
        }

        // Soft delete the reminder
        await ctx.db.patch(args.id, {
            isDeleted: true,
            updatedAt: Date.now()
        });
    },
});

// Helper function to fetch tags for a reminder
async function getTagsForReminder(ctx: { db: any }, reminderId: any) {
    const associations = await ctx.db
        .query("reminderTags")
        .withIndex("by_reminder", (q: any) => q.eq("reminderId", reminderId))
        .collect();

    const tags = await Promise.all(
        associations.map(async (assoc: any) => {
            const tag = await ctx.db.get(assoc.tagId);
            return tag && !tag.isDeleted ? tag : null;
        })
    );

    return tags.filter((tag: any) => tag !== null);
}

// Helper function to get subtask counts for a reminder
async function getSubtaskCounts(ctx: { db: any }, reminderId: any) {
    const subtasks = await ctx.db
        .query("subtasks")
        .withIndex("by_reminder", (q: any) => q.eq("reminderId", reminderId))
        .collect();

    return {
        total: subtasks.length,
        completed: subtasks.filter((s: any) => s.isCompleted).length,
    };
}

// Helper function to fetch subtasks for a reminder
async function getSubtasksForReminder(ctx: { db: any }, reminderId: any) {
    return await ctx.db
        .query("subtasks")
        .withIndex("by_reminder_order", (q: any) => q.eq("reminderId", reminderId))
        .collect();
}

export const getByUser = query({
    args: {},
    handler: async (ctx) => {
        const userId = await auth.getUserId(ctx);
        if (!userId) return [];

        const reminders = await ctx.db
            .query("reminders")
            .withIndex("by_user_active", (q) => q.eq("userId", userId).eq("isDeleted", false))
            .collect();

        // Fetch tags and subtask counts for each reminder
        const remindersWithTags = await Promise.all(
            reminders.map(async (reminder) => ({
                ...reminder,
                tags: await getTagsForReminder(ctx, reminder._id),
                subtaskCounts: await getSubtaskCounts(ctx, reminder._id),
            }))
        );

        return remindersWithTags;
    },
});

export const getById = query({
    args: { id: v.id("reminders") },
    handler: async (ctx, args) => {
        const userId = await auth.getUserId(ctx);
        if (!userId) return null;

        const reminder = await ctx.db.get(args.id);
        if (!reminder || reminder.userId !== userId) return null;

        // Include tags and subtasks
        const tags = await getTagsForReminder(ctx, reminder._id);
        const subtasks = await getSubtasksForReminder(ctx, reminder._id);

        return { ...reminder, tags, subtasks };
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

/**
 * Complete a recurring reminder - event-driven recurrence handling
 * If the reminder has a recurrence config, calculates next occurrence
 * and either reschedules or marks as complete if end condition is met
 */
export const completeRecurring = mutation({
    args: { id: v.id("reminders") },
    handler: async (ctx, args) => {
        const userId = await auth.getUserId(ctx);
        if (!userId) throw new Error("Unauthorized");

        const reminder = await ctx.db.get(args.id);
        if (!reminder) throw new Error("Reminder not found");
        if (reminder.userId !== userId) throw new Error("Unauthorized");

        const now = Date.now();

        // If not recurring, just mark as complete
        if (!reminder.recurrence) {
            await ctx.db.patch(args.id, {
                isCompleted: true,
                completedAt: now,
                updatedAt: now,
            });
            return { status: "completed", nextDueAt: null };
        }

        const recurrence = reminder.recurrence;
        const currentDueAt = reminder.dueAt ?? now;

        // Increment completed count
        const newCompletedCount = (recurrence.completedCount ?? 0) + 1;
        const updatedRecurrence = {
            ...recurrence,
            completedCount: newCompletedCount,
        };

        // Check if recurrence has ended
        if (isRecurrenceComplete(updatedRecurrence, currentDueAt)) {
            // Mark as complete, remove recurrence
            await ctx.db.patch(args.id, {
                isCompleted: true,
                completedAt: now,
                recurrence: undefined,
                updatedAt: now,
            });
            return { status: "recurrence_ended", nextDueAt: null };
        }

        // Calculate next occurrence
        const nextDueAt = calculateNextOccurrence(updatedRecurrence, currentDueAt, reminder.timezone);

        if (!nextDueAt) {
            // End condition met during calculation
            await ctx.db.patch(args.id, {
                isCompleted: true,
                completedAt: now,
                recurrence: undefined,
                updatedAt: now,
            });
            return { status: "recurrence_ended", nextDueAt: null };
        }

        // Reschedule for next occurrence
        await ctx.db.patch(args.id, {
            dueAt: nextDueAt,
            isCompleted: false,
            completedAt: undefined,
            recurrence: updatedRecurrence,
            updatedAt: now,
        });

        return { status: "rescheduled", nextDueAt };
    },
});

/**
 * Set recurrence on an existing reminder
 */
export const setRecurrence = mutation({
    args: {
        id: v.id("reminders"),
        recurrence: v.optional(recurrenceValidator),
    },
    handler: async (ctx, args) => {
        const userId = await auth.getUserId(ctx);
        if (!userId) throw new Error("Unauthorized");

        const reminder = await ctx.db.get(args.id);
        if (!reminder) throw new Error("Reminder not found");
        if (reminder.userId !== userId) throw new Error("Unauthorized");

        await ctx.db.patch(args.id, {
            recurrence: args.recurrence,
            updatedAt: Date.now(),
        });

        return args.id;
    },
});

/**
 * Migration: Remove deprecated isRecurring/recurrenceRule fields
 * Run this once to clean up old data, then remove from schema
 */
export const migrateRemoveOldRecurrenceFields = mutation({
    args: {},
    handler: async (ctx) => {
        const userId = await auth.getUserId(ctx);
        if (!userId) throw new Error("Unauthorized");

        const reminders = await ctx.db
            .query("reminders")
            .withIndex("by_user", (q) => q.eq("userId", userId))
            .collect();

        let migrated = 0;
        for (const reminder of reminders) {
            // Check if has old fields (using type assertion since schema now allows them)
            const r = reminder as typeof reminder & {
                isRecurring?: boolean;
                recurrenceRule?: string;
            };

            if (r.isRecurring !== undefined || r.recurrenceRule !== undefined) {
                // Convert old isRecurring to new recurrence format if needed
                let newRecurrence = r.recurrence;
                if (r.isRecurring && !newRecurrence) {
                    newRecurrence = {
                        pattern: "daily" as const,
                        endType: "never" as const,
                    };
                }

                await ctx.db.patch(reminder._id, {
                    isRecurring: undefined,
                    recurrenceRule: undefined,
                    recurrence: newRecurrence,
                    updatedAt: Date.now(),
                });
                migrated++;
            }
        }

        return { migrated, total: reminders.length };
    },
});
