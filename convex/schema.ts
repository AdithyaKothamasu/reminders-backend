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
        tagIds: v.optional(v.array(v.id("tags"))),

        // Core fields
        title: v.string(),
        notes: v.optional(v.string()),

        // Scheduling
        dueAt: v.optional(v.number()),        // Unix timestamp
        timezone: v.string(),                  // IANA timezone

        // Recurrence Configuration
        recurrence: v.optional(v.object({
            // Pattern type for easy UI binding
            pattern: v.union(
                v.literal("daily"),
                v.literal("weekdays"),      // Mon-Fri
                v.literal("weekly"),
                v.literal("biweekly"),
                v.literal("monthly"),
                v.literal("yearly"),
                v.literal("custom")
            ),

            // For custom patterns
            interval: v.optional(v.number()),           // Every N...
            intervalUnit: v.optional(v.union(
                v.literal("hour"),
                v.literal("day"),
                v.literal("week"),
                v.literal("month"),
                v.literal("year")
            )),

            // Day selection (for weekly/custom patterns)
            daysOfWeek: v.optional(v.array(v.number())), // 0=Sun, 1=Mon, ..., 6=Sat

            // Monthly options
            dayOfMonth: v.optional(v.number()),          // 1-31, or -1 for last day
            daysOfMonth: v.optional(v.array(v.number())), // Multiple specific days (1-31)
            weekOfMonth: v.optional(v.number()),         // 1-5, or -1 for last

            // Yearly options
            monthsOfYear: v.optional(v.array(v.number())), // Months 1-12

            // End conditions
            endType: v.union(
                v.literal("never"),
                v.literal("date"),
                v.literal("count")
            ),
            endDate: v.optional(v.number()),             // Unix timestamp
            endCount: v.optional(v.number()),            // After N occurrences
            completedCount: v.optional(v.number()),      // Track completed occurrences
        })),

        // DEPRECATED: Old recurrence fields (for backward compatibility with existing data)
        // TODO: Run migration to remove these after cleanup
        isRecurring: v.optional(v.boolean()),
        recurrenceRule: v.optional(v.string()),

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
        isAlarm: v.optional(v.boolean()),    // Whether to play alarm sound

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

    // User-created tags for organizing reminders
    tags: defineTable({
        userId: v.id("users"),
        clientId: v.string(), // Client-generated ID for idempotency
        name: v.string(),
        color: v.optional(v.string()), // Hex code
        icon: v.optional(v.string()), // Icon identifier
        isDeleted: v.optional(v.boolean()), // Soft delete for sync
        createdAt: v.number(),
        updatedAt: v.number(),
    })
        .index("by_user", ["userId"])
        .index("by_user_active", ["userId", "isDeleted"])
        .index("by_user_client_id", ["userId", "clientId"]),

    // Subtasks: lightweight sub-items within reminders
    subtasks: defineTable({
        reminderId: v.id("reminders"),       // Parent reminder
        title: v.string(),                    // Subtask title
        isCompleted: v.boolean(),             // Completion status
        completedAt: v.optional(v.number()),  // When completed
        sortOrder: v.number(),                // For ordering subtasks
        createdAt: v.number(),
        updatedAt: v.number(),
    })
        .index("by_reminder", ["reminderId"])
        .index("by_reminder_order", ["reminderId", "sortOrder"]),
});
