import { mutation, query } from "./_generated/server";
import { v } from "convex/values";
import { auth } from "./auth";

// ============================================
// Tag CRUD Operations
// ============================================

export const create = mutation({
    args: {
        name: v.string(),
        color: v.optional(v.string()),
    },
    handler: async (ctx, args) => {
        const userId = await auth.getUserId(ctx);
        if (!userId) throw new Error("Unauthorized");

        // Check if tag with same name already exists for this user
        const existing = await ctx.db
            .query("tags")
            .withIndex("by_user_name", (q) => q.eq("userId", userId).eq("name", args.name))
            .first();

        if (existing && !existing.isDeleted) {
            throw new Error("A tag with this name already exists");
        }

        // If soft-deleted tag exists with same name, restore it
        if (existing && existing.isDeleted) {
            await ctx.db.patch(existing._id, {
                isDeleted: false,
                color: args.color,
                updatedAt: Date.now(),
            });
            return existing._id;
        }

        const id = await ctx.db.insert("tags", {
            userId,
            name: args.name,
            color: args.color,
            isDeleted: false,
            createdAt: Date.now(),
            updatedAt: Date.now(),
        });
        return id;
    },
});

export const update = mutation({
    args: {
        id: v.id("tags"),
        name: v.string(),
        color: v.optional(v.string()),
    },
    handler: async (ctx, args) => {
        const userId = await auth.getUserId(ctx);
        if (!userId) throw new Error("Unauthorized");

        const tag = await ctx.db.get(args.id);
        if (!tag || tag.userId !== userId) throw new Error("Unauthorized");

        // Check if another tag with the new name exists
        if (args.name !== tag.name) {
            const existing = await ctx.db
                .query("tags")
                .withIndex("by_user_name", (q) => q.eq("userId", userId).eq("name", args.name))
                .first();

            if (existing && !existing.isDeleted) {
                throw new Error("A tag with this name already exists");
            }
        }

        await ctx.db.patch(args.id, {
            name: args.name,
            color: args.color,
            updatedAt: Date.now(),
        });
        return args.id;
    },
});

export const deleteTag = mutation({
    args: { id: v.id("tags") },
    handler: async (ctx, args) => {
        const userId = await auth.getUserId(ctx);
        if (!userId) throw new Error("Unauthorized");

        const tag = await ctx.db.get(args.id);
        if (!tag || tag.userId !== userId) throw new Error("Unauthorized");

        // Soft delete the tag
        await ctx.db.patch(args.id, {
            isDeleted: true,
            updatedAt: Date.now(),
        });

        // Remove all reminder-tag associations for this tag
        const associations = await ctx.db
            .query("reminderTags")
            .withIndex("by_tag", (q) => q.eq("tagId", args.id))
            .collect();

        for (const assoc of associations) {
            await ctx.db.delete(assoc._id);
        }
    },
});

export const getByUser = query({
    args: {},
    handler: async (ctx) => {
        const userId = await auth.getUserId(ctx);
        if (!userId) return [];

        return await ctx.db
            .query("tags")
            .withIndex("by_user_active", (q) => q.eq("userId", userId).eq("isDeleted", false))
            .collect();
    },
});

export const getById = query({
    args: { id: v.id("tags") },
    handler: async (ctx, args) => {
        const userId = await auth.getUserId(ctx);
        if (!userId) return null;

        const tag = await ctx.db.get(args.id);
        if (!tag || tag.userId !== userId) return null;
        return tag;
    },
});

// ============================================
// Reminder-Tag Association Functions
// ============================================

export const addToReminder = mutation({
    args: {
        reminderId: v.id("reminders"),
        tagId: v.id("tags"),
    },
    handler: async (ctx, args) => {
        const userId = await auth.getUserId(ctx);
        if (!userId) throw new Error("Unauthorized");

        // Verify reminder ownership
        const reminder = await ctx.db.get(args.reminderId);
        if (!reminder || reminder.userId !== userId) {
            throw new Error("Reminder not found");
        }

        // Verify tag ownership
        const tag = await ctx.db.get(args.tagId);
        if (!tag || tag.userId !== userId || tag.isDeleted) {
            throw new Error("Tag not found");
        }

        // Check if association already exists
        const existing = await ctx.db
            .query("reminderTags")
            .withIndex("by_reminder_tag", (q) =>
                q.eq("reminderId", args.reminderId).eq("tagId", args.tagId)
            )
            .first();

        if (existing) {
            return existing._id; // Already associated
        }

        const id = await ctx.db.insert("reminderTags", {
            reminderId: args.reminderId,
            tagId: args.tagId,
            createdAt: Date.now(),
        });
        return id;
    },
});

export const removeFromReminder = mutation({
    args: {
        reminderId: v.id("reminders"),
        tagId: v.id("tags"),
    },
    handler: async (ctx, args) => {
        const userId = await auth.getUserId(ctx);
        if (!userId) throw new Error("Unauthorized");

        // Verify reminder ownership
        const reminder = await ctx.db.get(args.reminderId);
        if (!reminder || reminder.userId !== userId) {
            throw new Error("Reminder not found");
        }

        // Find and delete the association
        const association = await ctx.db
            .query("reminderTags")
            .withIndex("by_reminder_tag", (q) =>
                q.eq("reminderId", args.reminderId).eq("tagId", args.tagId)
            )
            .first();

        if (association) {
            await ctx.db.delete(association._id);
        }
    },
});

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

        // Get all tag associations for this reminder
        const associations = await ctx.db
            .query("reminderTags")
            .withIndex("by_reminder", (q) => q.eq("reminderId", args.reminderId))
            .collect();

        // Fetch the actual tags
        const tags = await Promise.all(
            associations.map(async (assoc) => {
                const tag = await ctx.db.get(assoc.tagId);
                return tag && !tag.isDeleted ? tag : null;
            })
        );

        return tags.filter((tag) => tag !== null);
    },
});

export const getRemindersWithTag = query({
    args: { tagId: v.id("tags") },
    handler: async (ctx, args) => {
        const userId = await auth.getUserId(ctx);
        if (!userId) return [];

        // Verify tag ownership
        const tag = await ctx.db.get(args.tagId);
        if (!tag || tag.userId !== userId) {
            return [];
        }

        // Get all reminder associations for this tag
        const associations = await ctx.db
            .query("reminderTags")
            .withIndex("by_tag", (q) => q.eq("tagId", args.tagId))
            .collect();

        // Fetch the actual reminders
        const reminders = await Promise.all(
            associations.map(async (assoc) => {
                const reminder = await ctx.db.get(assoc.reminderId);
                return reminder && !reminder.isDeleted ? reminder : null;
            })
        );

        return reminders.filter((reminder) => reminder !== null);
    },
});

// ============================================
// Bulk Operations
// ============================================

export const setTagsForReminder = mutation({
    args: {
        reminderId: v.id("reminders"),
        tagIds: v.array(v.id("tags")),
    },
    handler: async (ctx, args) => {
        const userId = await auth.getUserId(ctx);
        if (!userId) throw new Error("Unauthorized");

        // Verify reminder ownership
        const reminder = await ctx.db.get(args.reminderId);
        if (!reminder || reminder.userId !== userId) {
            throw new Error("Reminder not found");
        }

        // Verify all tags belong to user
        for (const tagId of args.tagIds) {
            const tag = await ctx.db.get(tagId);
            if (!tag || tag.userId !== userId || tag.isDeleted) {
                throw new Error(`Tag ${tagId} not found`);
            }
        }

        // Get existing associations
        const existingAssocs = await ctx.db
            .query("reminderTags")
            .withIndex("by_reminder", (q) => q.eq("reminderId", args.reminderId))
            .collect();

        const existingTagIds = new Set(existingAssocs.map((a) => a.tagId.toString()));
        const newTagIds = new Set(args.tagIds.map((id) => id.toString()));

        // Remove tags that are no longer in the list
        for (const assoc of existingAssocs) {
            if (!newTagIds.has(assoc.tagId.toString())) {
                await ctx.db.delete(assoc._id);
            }
        }

        // Add new tags
        for (const tagId of args.tagIds) {
            if (!existingTagIds.has(tagId.toString())) {
                await ctx.db.insert("reminderTags", {
                    reminderId: args.reminderId,
                    tagId,
                    createdAt: Date.now(),
                });
            }
        }
    },
});
