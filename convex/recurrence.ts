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
        v.literal("hour"),
        v.literal("day"),
        v.literal("week"),
        v.literal("month"),
        v.literal("year")
    )),
    daysOfWeek: v.optional(v.array(v.number())),
    dayOfMonth: v.optional(v.number()),
    daysOfMonth: v.optional(v.array(v.number())),
    weekOfMonth: v.optional(v.number()),
    monthsOfYear: v.optional(v.array(v.number())),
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
        case "hour":
            result.setHours(result.getHours() + interval);
            break;
        case "day":
            result.setDate(result.getDate() + interval);
            break;
        case "week":
            // If specific days of week are selected, find the next matching day
            if (config.daysOfWeek && config.daysOfWeek.length > 0) {
                return getNextDayOfWeek(date, config.daysOfWeek, interval);
            }
            result.setDate(result.getDate() + interval * 7);
            break;
        case "month":
            // If multiple days of month are specified, find the next one
            if (config.daysOfMonth && config.daysOfMonth.length > 0) {
                return getNextDaysOfMonth(date, config.daysOfMonth, interval);
            }
            // If weekOfMonth + dayOfMonth ("on the Nth weekday") mode
            if (config.weekOfMonth !== undefined && config.dayOfMonth !== undefined) {
                return getNextWeekOfMonth(date, config.weekOfMonth, config.dayOfMonth, interval);
            }
            result.setMonth(result.getMonth() + interval);
            break;
        case "year":
            // If specific months are selected, find the next matching month
            if (config.monthsOfYear && config.monthsOfYear.length > 0) {
                return getNextMonthsOfYear(date, config.monthsOfYear, interval);
            }
            result.setFullYear(result.getFullYear() + interval);
            break;
    }

    return result;
}

/**
 * For monthly custom with multiple specific days (daysOfMonth array).
 * Finds the next day in the list after the current date.
 */
function getNextDaysOfMonth(date: Date, daysOfMonth: number[], monthInterval: number): Date {
    const sorted = [...daysOfMonth].sort((a, b) => a - b);
    const currentDay = date.getDate();

    // Look for the next day in the current month
    for (const day of sorted) {
        if (day > currentDay) {
            const result = new Date(date);
            const daysInMonth = new Date(result.getFullYear(), result.getMonth() + 1, 0).getDate();
            result.setDate(Math.min(day, daysInMonth));
            return result;
        }
    }

    // No more days this month, go to next interval month and use the first day
    const result = new Date(date);
    result.setMonth(result.getMonth() + monthInterval);
    const daysInMonth = new Date(result.getFullYear(), result.getMonth() + 1, 0).getDate();
    result.setDate(Math.min(sorted[0]!, daysInMonth));
    return result;
}

/**
 * For monthly custom "on the Nth weekday" mode.
 * weekOfMonth: 1-5 or -1 for last. dayOfMonth is repurposed as day-of-week (0-6).
 */
function getNextWeekOfMonth(date: Date, weekOfMonth: number, dayOfWeek: number, monthInterval: number): Date {
    const result = new Date(date);
    result.setMonth(result.getMonth() + monthInterval);
    result.setDate(1);

    if (weekOfMonth === -1) {
        // Last occurrence of the day in the month
        const lastDay = new Date(result.getFullYear(), result.getMonth() + 1, 0).getDate();
        result.setDate(lastDay);
        while (result.getDay() !== dayOfWeek) {
            result.setDate(result.getDate() - 1);
        }
    } else {
        // Nth occurrence
        while (result.getDay() !== dayOfWeek) {
            result.setDate(result.getDate() + 1);
        }
        result.setDate(result.getDate() + (weekOfMonth - 1) * 7);
    }

    // Preserve time from original date
    result.setHours(date.getHours(), date.getMinutes(), date.getSeconds(), date.getMilliseconds());
    return result;
}

/**
 * For yearly custom with specific months (monthsOfYear array).
 * Finds the next month in the list after the current month.
 */
function getNextMonthsOfYear(date: Date, monthsOfYear: number[], yearInterval: number): Date {
    const sorted = [...monthsOfYear].sort((a, b) => a - b);
    const currentMonth = date.getMonth() + 1; // 1-indexed

    // Look for next month in the current year
    for (const month of sorted) {
        if (month > currentMonth) {
            const result = new Date(date);
            result.setMonth(month - 1); // 0-indexed
            return result;
        }
    }

    // No more months this year, go to next interval year and use the first month
    const result = new Date(date);
    result.setFullYear(result.getFullYear() + yearInterval);
    result.setMonth(sorted[0]! - 1); // 0-indexed
    return result;
}
