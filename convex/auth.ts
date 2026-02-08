import { convexAuth } from "@convex-dev/auth/server";
import { ConvexCredentials } from "@convex-dev/auth/providers/ConvexCredentials";
import type { Id } from "./_generated/dataModel";
import { ResendOTP } from "./ResendOTP";

const appleReviewProvider = ConvexCredentials({
    id: "apple-review",
    authorize: async (credentials) => {
        if (process.env.APPLE_REVIEW_ENABLED !== "true") return null;

        const identifier = String(credentials.identifier ?? "").trim().toLowerCase();
        const otp = String(credentials.otp ?? "").trim();

        const expectedIdentifier = String(process.env.APPLE_REVIEW_IDENTIFIER ?? "")
            .trim()
            .toLowerCase();
        const expectedOtp = String(process.env.APPLE_REVIEW_OTP ?? "").trim();
        const reviewUserId = process.env.APPLE_REVIEW_USER_ID as Id<"users"> | undefined;

        if (!expectedIdentifier || !expectedOtp || !reviewUserId) return null;
        if (identifier !== expectedIdentifier) return null;
        if (otp !== expectedOtp) return null;

        return { userId: reviewUserId };
    },
});

export const { auth, signIn, signOut, store, isAuthenticated } = convexAuth({
    providers: [ResendOTP, appleReviewProvider],
});
