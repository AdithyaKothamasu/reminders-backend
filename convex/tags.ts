import { internalMutation, mutation, query } from "./_generated/server";
import type { Id } from "./_generated/dataModel";
import { v } from "convex/values";
import { auth } from "./auth";

function withClientIdFallback<T extends { _id: Id<"tags">; clientId?: string }>(tag: T) {
    return {
        ...tag,
        clientId: tag.clientId ?? tag._id.toString(),
    };
}

async function requireUserId(ctx: any): Promise<Id<"users">> {
    const userId = await auth.getUserId(ctx);
    if (!userId) throw new Error("Unauthorized");
    return userId;
}

async function getOwnedReminderOrThrow(
    ctx: any,
    reminderId: Id<"reminders">,
    userId: Id<"users">
) {
    const reminder = await ctx.db.get(reminderId);
    if (!reminder || reminder.userId !== userId) {
        throw new Error("Reminder not found");
    }
    return reminder;
}

async function getOwnedActiveTagOrThrow(ctx: any, tagId: Id<"tags">, userId: Id<"users">) {
    const tag = await ctx.db.get(tagId);
    if (!tag || tag.userId !== userId || tag.isDeleted) {
        throw new Error("Tag not found");
    }
    return tag;
}

function dedupeTagIds(tagIds: Id<"tags">[]): Id<"tags">[] {
    const seen = new Set<string>();
    const unique: Id<"tags">[] = [];

    for (const tagId of tagIds) {
        const key = tagId.toString();
        if (seen.has(key)) continue;
        seen.add(key);
        unique.push(tagId);
    }

    return unique;
}

async function validateTagOwnership(ctx: any, userId: Id<"users">, tagIds: Id<"tags">[]) {
    for (const tagId of tagIds) {
        await getOwnedActiveTagOrThrow(ctx, tagId, userId);
    }
}

export const getByUser = query({
    args: {},
    handler: async (ctx) => {
        const userId = await auth.getUserId(ctx);
        if (!userId) return [];

        const tags = await ctx.db
            .query("tags")
            .withIndex("by_user", (q) => q.eq("userId", userId))
            .collect();

        return tags.filter((tag) => !tag.isDeleted).map(withClientIdFallback);
    },
});

export const getById = query({
    args: { id: v.id("tags") },
    handler: async (ctx, args) => {
        const userId = await auth.getUserId(ctx);
        if (!userId) return null;

        const tag = await ctx.db.get(args.id);
        if (!tag || tag.userId !== userId || tag.isDeleted) return null;
        return withClientIdFallback(tag);
    },
});

export const create = mutation({
    args: {
        clientId: v.string(),
        name: v.string(),
        color: v.optional(v.string()),
        icon: v.optional(v.string()),
        updatedAt: v.number(),
    },
    handler: async (ctx, args) => {
        const userId = await requireUserId(ctx);

        const existing = await ctx.db
            .query("tags")
            .withIndex("by_user_client_id", (q) =>
                q.eq("userId", userId).eq("clientId", args.clientId)
            )
            .first();

        if (existing) {
            return existing._id;
        }

        const id = await ctx.db.insert("tags", {
            userId,
            clientId: args.clientId,
            name: args.name,
            color: args.color,
            icon: args.icon,
            isDeleted: false,
            createdAt: Date.now(),
            updatedAt: args.updatedAt,
        });

        return id;
    },
});

export const update = mutation({
    args: {
        id: v.id("tags"),
        name: v.optional(v.string()),
        color: v.optional(v.string()),
        icon: v.optional(v.string()),
        updatedAt: v.number(),
    },
    handler: async (ctx, args) => {
        const userId = await requireUserId(ctx);

        const tag = await ctx.db.get(args.id);
        if (!tag || tag.userId !== userId) throw new Error("Tag not found");

        if (args.updatedAt <= tag.updatedAt) {
            return tag._id;
        }

        const patch: {
            name?: string;
            color?: string;
            icon?: string;
            updatedAt: number;
        } = {
            updatedAt: args.updatedAt,
        };

        if (args.name !== undefined) patch.name = args.name;
        if (args.color !== undefined) patch.color = args.color;
        if (args.icon !== undefined) patch.icon = args.icon;

        await ctx.db.patch(args.id, patch);
        return args.id;
    },
});

export const deleteTag = mutation({
    args: { id: v.id("tags") },
    handler: async (ctx, args) => {
        const userId = await requireUserId(ctx);

        const tag = await ctx.db.get(args.id);
        if (!tag || tag.userId !== userId) throw new Error("Tag not found");

        const now = Date.now();
        await ctx.db.patch(args.id, {
            isDeleted: true,
            updatedAt: now,
        });

        // Keep reminders clean by removing deleted tag ids.
        const reminders = await ctx.db
            .query("reminders")
            .withIndex("by_user", (q) => q.eq("userId", userId))
            .collect();

        for (const reminder of reminders) {
            const currentTagIds: Id<"tags">[] = reminder.tagIds ?? [];
            const hasTag = currentTagIds.some((tagId) => tagId === args.id);
            if (!hasTag) continue;

            await ctx.db.patch(reminder._id, {
                tagIds: currentTagIds.filter((tagId) => tagId !== args.id),
                updatedAt: now,
            });
        }
    },
});

export const addToReminder = mutation({
    args: {
        reminderId: v.id("reminders"),
        tagId: v.id("tags"),
    },
    handler: async (ctx, args) => {
        const userId = await requireUserId(ctx);

        const reminder = await getOwnedReminderOrThrow(ctx, args.reminderId, userId);
        await getOwnedActiveTagOrThrow(ctx, args.tagId, userId);

        const currentTagIds: Id<"tags">[] = reminder.tagIds ?? [];
        if (currentTagIds.some((tagId) => tagId === args.tagId)) {
            return args.reminderId;
        }

        await ctx.db.patch(args.reminderId, {
            tagIds: [...currentTagIds, args.tagId],
            updatedAt: Date.now(),
        });

        return args.reminderId;
    },
});

export const removeFromReminder = mutation({
    args: {
        reminderId: v.id("reminders"),
        tagId: v.id("tags"),
    },
    handler: async (ctx, args) => {
        const userId = await requireUserId(ctx);

        const reminder = await getOwnedReminderOrThrow(ctx, args.reminderId, userId);
        const currentTagIds: Id<"tags">[] = reminder.tagIds ?? [];
        const nextTagIds = currentTagIds.filter((tagId) => tagId !== args.tagId);

        if (nextTagIds.length === currentTagIds.length) {
            return args.reminderId;
        }

        await ctx.db.patch(args.reminderId, {
            tagIds: nextTagIds,
            updatedAt: Date.now(),
        });

        return args.reminderId;
    },
});

export const setTagsForReminder = mutation({
    args: {
        reminderId: v.id("reminders"),
        tagIds: v.array(v.id("tags")),
    },
    handler: async (ctx, args) => {
        const userId = await requireUserId(ctx);

        await getOwnedReminderOrThrow(ctx, args.reminderId, userId);

        const nextTagIds = dedupeTagIds(args.tagIds);
        await validateTagOwnership(ctx, userId, nextTagIds);

        await ctx.db.patch(args.reminderId, {
            tagIds: nextTagIds,
            updatedAt: Date.now(),
        });

        return args.reminderId;
    },
});

export const getByReminder = query({
    args: { reminderId: v.id("reminders") },
    handler: async (ctx, args) => {
        const userId = await auth.getUserId(ctx);
        if (!userId) return [];

        const reminder = await ctx.db.get(args.reminderId);
        if (!reminder || reminder.userId !== userId) {
            return [];
        }

        const tagIds = reminder.tagIds ?? [];
        if (tagIds.length === 0) return [];

        const tags = await Promise.all(tagIds.map((tagId) => ctx.db.get(tagId)));
        const visibleTags = tags.filter(
            (tag): tag is NonNullable<typeof tag> =>
                tag !== null && tag.userId === userId && !tag.isDeleted
        );
        return visibleTags.map(withClientIdFallback);
    },
});

export const getRemindersWithTag = query({
    args: { tagId: v.id("tags") },
    handler: async (ctx, args) => {
        const userId = await auth.getUserId(ctx);
        if (!userId) return [];

        const tag = await ctx.db.get(args.tagId);
        if (!tag || tag.userId !== userId || tag.isDeleted) {
            return [];
        }

        const reminders = await ctx.db
            .query("reminders")
            .withIndex("by_user_active", (q) => q.eq("userId", userId).eq("isDeleted", false))
            .collect();

        return reminders.filter((reminder) =>
            (reminder.tagIds ?? []).some((tagId) => tagId === args.tagId)
        );
    },
});

export const backfillClientIds = mutation({
    args: {},
    handler: async (ctx) => {
        const userId = await requireUserId(ctx);

        const tags = await ctx.db
            .query("tags")
            .withIndex("by_user", (q) => q.eq("userId", userId))
            .collect();

        let migrated = 0;
        for (const tag of tags) {
            if (tag.clientId) continue;
            migrated += 1;

            await ctx.db.patch(tag._id, {
                clientId: tag._id.toString(),
                updatedAt: Date.now(),
            });
        }

        return { migrated, total: tags.length };
    },
});

export const backfillClientIdsInternal = internalMutation({
    args: {},
    handler: async (ctx) => {
        const tags = await ctx.db.query("tags").collect();

        let migrated = 0;
        for (const tag of tags) {
            if (tag.clientId) continue;
            migrated += 1;

            await ctx.db.patch(tag._id, {
                clientId: tag._id.toString(),
                updatedAt: Date.now(),
            });
        }

        return { migrated, total: tags.length };
    },
});
