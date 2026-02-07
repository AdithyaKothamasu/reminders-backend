import { v } from "convex/values";
import type { Infer } from "convex/values";

// Recurrence configuration validator (matches schema)
export const recurrenceValidator = v.object({
    pattern: v.union(
        v.literal("daily"),
        v.literal("weekdays"),
        v.literal("weekly"),
        v.literal("biweekly"),
        v.literal("monthly"),
        v.literal("yearly"),
        v.literal("custom")
    ),
    interval: v.optional(v.number()),
    intervalUnit: v.optional(v.union(
        v.literal("day"),
        v.literal("week"),
        v.literal("month"),
        v.literal("year")
    )),
    daysOfWeek: v.optional(v.array(v.number())),
    dayOfMonth: v.optional(v.number()),
    weekOfMonth: v.optional(v.number()),
    endType: v.union(
        v.literal("never"),
        v.literal("date"),
        v.literal("count")
    ),
    endDate: v.optional(v.number()),
    endCount: v.optional(v.number()),
    completedCount: v.optional(v.number()),
});

export type RecurrenceConfig = Infer<typeof recurrenceValidator>;

// Preset configurations for common patterns
export const recurrencePresets = {
    daily: (): RecurrenceConfig => ({
        pattern: "daily",
        endType: "never",
    }),
    weekdays: (): RecurrenceConfig => ({
        pattern: "weekdays",
        daysOfWeek: [1, 2, 3, 4, 5], // Mon-Fri
        endType: "never",
    }),
    weekly: (daysOfWeek?: number[]): RecurrenceConfig => ({
        pattern: "weekly",
        daysOfWeek: daysOfWeek ?? [new Date().getDay()],
        endType: "never",
    }),
    biweekly: (daysOfWeek?: number[]): RecurrenceConfig => ({
        pattern: "biweekly",
        daysOfWeek: daysOfWeek ?? [new Date().getDay()],
        endType: "never",
    }),
    monthly: (dayOfMonth?: number): RecurrenceConfig => ({
        pattern: "monthly",
        dayOfMonth: dayOfMonth ?? new Date().getDate(),
        endType: "never",
    }),
    yearly: (): RecurrenceConfig => ({
        pattern: "yearly",
        endType: "never",
    }),
    custom: (interval: number, unit: "day" | "week" | "month" | "year"): RecurrenceConfig => ({
        pattern: "custom",
        interval,
        intervalUnit: unit,
        endType: "never",
    }),
};

/**
 * Calculate the next occurrence date based on recurrence config
 * Returns null if recurrence has ended
 */
export function calculateNextOccurrence(
    config: RecurrenceConfig,
    currentDueAt: number,
    timezone: string
): number | null {
    // Check end conditions
    if (config.endType === "count") {
        const completed = config.completedCount ?? 0;
        const endCount = config.endCount ?? 1;
        if (completed >= endCount) return null;
    }

    if (config.endType === "date" && config.endDate) {
        if (currentDueAt >= config.endDate) return null;
    }

    const currentDate = new Date(currentDueAt);
    let nextDate: Date;

    switch (config.pattern) {
        case "daily":
            nextDate = addDays(currentDate, 1);
            break;

        case "weekdays":
            nextDate = getNextWeekday(currentDate);
            break;

        case "weekly":
            nextDate = getNextDayOfWeek(currentDate, config.daysOfWeek ?? [currentDate.getDay()], 1);
            break;

        case "biweekly":
            nextDate = getNextDayOfWeek(currentDate, config.daysOfWeek ?? [currentDate.getDay()], 2);
            break;

        case "monthly":
            nextDate = getNextMonthlyDate(currentDate, config.dayOfMonth ?? currentDate.getDate());
            break;

        case "yearly":
            nextDate = addYears(currentDate, 1);
            break;

        case "custom":
            nextDate = calculateCustomInterval(currentDate, config);
            break;

        default:
            return null;
    }

    // Final check against end date
    if (config.endType === "date" && config.endDate && nextDate.getTime() > config.endDate) {
        return null;
    }

    return nextDate.getTime();
}

/**
 * Check if recurrence has reached its end condition
 */
export function isRecurrenceComplete(config: RecurrenceConfig, currentDueAt: number): boolean {
    if (config.endType === "never") return false;

    if (config.endType === "count") {
        const completed = config.completedCount ?? 0;
        const endCount = config.endCount ?? 1;
        return completed >= endCount;
    }

    if (config.endType === "date" && config.endDate) {
        return currentDueAt >= config.endDate;
    }

    return false;
}

// ============ Helper Functions ============

function addDays(date: Date, days: number): Date {
    const result = new Date(date);
    result.setDate(result.getDate() + days);
    return result;
}

function addYears(date: Date, years: number): Date {
    const result = new Date(date);
    result.setFullYear(result.getFullYear() + years);
    return result;
}

function getNextWeekday(date: Date): Date {
    const result = addDays(date, 1);
    const day = result.getDay();

    // Skip Saturday (6) and Sunday (0)
    if (day === 6) return addDays(result, 2); // Sat -> Mon
    if (day === 0) return addDays(result, 1); // Sun -> Mon

    return result;
}

function getNextDayOfWeek(date: Date, daysOfWeek: number[], weekInterval: number): Date {
    if (daysOfWeek.length === 0) return addDays(date, 7 * weekInterval);

    const sortedDays = [...daysOfWeek].sort((a, b) => a - b);
    const currentDay = date.getDay();

    // Find next day in current week
    for (const targetDay of sortedDays) {
        if (targetDay > currentDay) {
            return addDays(date, targetDay - currentDay);
        }
    }

    // Move to next week (or N weeks for biweekly) and get first matching day
    const firstSortedDay = sortedDays[0];
    if (firstSortedDay === undefined) {
        return addDays(date, 7 * weekInterval);
    }

    const daysUntilNextWeek = 7 - currentDay + firstSortedDay;
    const extraWeeks = (weekInterval - 1) * 7;
    return addDays(date, daysUntilNextWeek + extraWeeks);
}

function getNextMonthlyDate(date: Date, targetDayOfMonth: number): Date {
    const result = new Date(date);
    result.setMonth(result.getMonth() + 1);

    // Handle "last day of month" (-1)
    if (targetDayOfMonth === -1) {
        result.setMonth(result.getMonth() + 1);
        result.setDate(0); // Last day of previous month
    } else {
        // Clamp to valid day for the month
        const daysInMonth = new Date(result.getFullYear(), result.getMonth() + 1, 0).getDate();
        result.setDate(Math.min(targetDayOfMonth, daysInMonth));
    }

    return result;
}

function calculateCustomInterval(date: Date, config: RecurrenceConfig): Date {
    const interval = config.interval ?? 1;
    const unit = config.intervalUnit ?? "day";

    const result = new Date(date);

    switch (unit) {
        case "day":
            result.setDate(result.getDate() + interval);
            break;
        case "week":
            result.setDate(result.getDate() + interval * 7);
            break;
        case "month":
            result.setMonth(result.getMonth() + interval);
            break;
        case "year":
            result.setFullYear(result.getFullYear() + interval);
            break;
    }

    return result;
}
