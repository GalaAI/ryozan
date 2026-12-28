/** The widest screen that gets the phone portal. DashboardLayout switches at the same width. */
// eslint-disable-next-line no-restricted-syntax -- a breakpoint, not spacing
export const PHONE_QUERY = '(max-width: 720px)'
export const onPhone = () => window.matchMedia(PHONE_QUERY).matches
