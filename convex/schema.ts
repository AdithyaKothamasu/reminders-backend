import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";
import { authTables } from "@convex-dev/auth/server";

export default defineSchema({
    ...authTables,

    // Reminder lists/categories
    lists: defineTable({
        userId: v.id("users"),
        name: v.string(),
        color: v.optional(v.string()), // Hex code
        isDefault: v.boolean(),
        isDeleted: v.optional(v.boolean()), // Soft delete for sync
        createdAt: v.number(),
        updatedAt: v.number(),
    })
        .index("by_user", ["userId"])
        .index("by_user_active", ["userId", "isDeleted"]),

    // Core reminders table
    reminders: defineTable({
        userId: v.id("users"),
        listId: v.optional(v.id("lists")),

        // Core fields
        title: v.string(),
        notes: v.optional(v.string()),

        // Scheduling
        dueAt: v.optional(v.number()),        // Unix timestamp
        timezone: v.string(),                  // IANA timezone

        // Recurrence
        isRecurring: v.boolean(),
        recurrenceRule: v.optional(v.string()), // RRULE format

        // Priority: low | medium | high | urgent
        priority: v.union(
            v.literal("low"),
            v.literal("medium"),
            v.literal("high"),
            v.literal("urgent")
        ),

        // Status
        isCompleted: v.boolean(),
        completedAt: v.optional(v.number()),

        // Offline sync
        clientId: v.string(),                  // Client-generated UUID
        updatedAt: v.number(),                 // For last-write-wins
        isDeleted: v.optional(v.boolean()),    // Soft delete

        createdAt: v.number(),
    })
        .index("by_user", ["userId"])
        .index("by_user_active", ["userId", "isDeleted"]) // Efficient fetch of active items
        .index("by_user_list", ["userId", "listId"])
        .index("by_user_due", ["userId", "dueAt"])
        .index("by_client_id", ["clientId"]),

    // Scheduled notification jobs
    scheduledNotifications: defineTable({
        reminderId: v.id("reminders"),
        userId: v.id("users"),
        scheduledFor: v.number(),
        status: v.union(
            v.literal("pending"),
            v.literal("sent"),
            v.literal("cancelled")
        ),
        createdAt: v.number(),
    })
        .index("by_reminder", ["reminderId"])
        .index("by_status_time", ["status", "scheduledFor"]),
});
