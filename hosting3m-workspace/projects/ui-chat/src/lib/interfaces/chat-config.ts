import { ChatTexts } from './chat-texts';

export interface ChatAttachmentsConfig {
    /** Shows the paperclip and allows sending one file per message. Default: false. */
    enabled?: boolean;
    /** Client-side size limit in MB. Capped at the 5 MB hard limit. Default: 5. */
    maxSizeMb?: number;
    /** Allowed MIME types. Default: JPEG, PNG, WebP, PDF and XML. */
    accept?: string[];
}

export interface ChatConfig {
    apiUrl_ai: string;
    logoUrl: string;
    title: string;
    /** Header, user bubbles and send button. A `#rrggbb` value also picks a readable text color. */
    primaryColor: string;
    /** Optional. Replaces any of the default Spanish texts. */
    texts?: Partial<ChatTexts>;
    /** Optional. Omitting it keeps the chat text-only, exactly as before. */
    attachments?: ChatAttachmentsConfig;
}
