// Public web address, used for the link inside shared results. Platform-specific
// (the web app uses its own origin). Unset → people share the text without a link.
export const WEB_URL: string = process.env.EXPO_PUBLIC_WEB_URL ?? '';
