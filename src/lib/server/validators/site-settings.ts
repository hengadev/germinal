import { z } from 'zod';

export const senderEmailSchema = z.object({
    senderEmail: z.string()
        .min(1, 'Email requis')
        .email('Adresse email invalide')
        .max(255, 'L’adresse ne doit pas dépasser 255 caractères.')
        .toLowerCase(),
});

export type SenderEmailInput = z.infer<typeof senderEmailSchema>;
