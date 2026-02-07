import { Email } from "@convex-dev/auth/providers/Email";
import { Resend as ResendAPI } from "resend";
import { generateRandomString } from "@oslojs/crypto/random";
import type { RandomReader } from "@oslojs/crypto/random";

export const ResendOTP = Email({
    id: "resend-otp",
    apiKey: process.env.AUTH_RESEND_KEY,
    maxAge: 60 * 15, // 15 minutes

    async generateVerificationToken() {
        const random: RandomReader = {
            read(bytes) {
                crypto.getRandomValues(bytes);
            },
        };
        const alphabet = "0123456789";
        const length = 6;
        return generateRandomString(random, alphabet, length);
    },

    async sendVerificationRequest({ identifier: email, provider, token }) {
        const resend = new ResendAPI(provider.apiKey);
        const { error } = await resend.emails.send({
            from: "Reminders <noreply@adithya.cloud>",
            to: [email],
            subject: "Your Reminders sign-in code",
            text: `Your verification code is: ${token}\n\nThis code expires in 15 minutes.`,
        });

        if (error) {
            throw new Error(JSON.stringify(error));
        }
    },
});
