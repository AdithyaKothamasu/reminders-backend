import { internalAction, internalMutation, internalQuery } from "./_generated/server";
import { v } from "convex/values";
import { internal } from "./_generated/api";

export const getPending = internalQuery({
    args: {},
    handler: async (ctx) => {
        const now = Date.now();
        return await ctx.db
            .query("scheduledNotifications")
            .withIndex("by_status_time", (q) =>
                q.eq("status", "pending").lte("scheduledFor", now)
            )
            .take(20);
    },
});

export const markSent = internalMutation({
    args: { ids: v.array(v.id("scheduledNotifications")) },
    handler: async (ctx, args) => {
        for (const id of args.ids) {
            await ctx.db.patch(id, { status: "sent" });
        }
    },
});

export const sendDue = internalAction({
    args: {},
    handler: async (ctx) => {
        const pending = await ctx.runQuery(internal.notifications.getPending);

        if (pending.length === 0) return;

        const sentIds = [];

        for (const notif of pending) {
            // TODO: Replace with actual Expo/FCM push call
            console.log(`[Notification] Sending for Reminder ${notif.reminderId} to User ${notif.userId}`);

            // In real app:
            // await fetch('https://exp.host/--/api/v2/push/send', ...)

            sentIds.push(notif._id);
        }

        if (sentIds.length > 0) {
            await ctx.runMutation(internal.notifications.markSent, { ids: sentIds });
        }
    },
});
