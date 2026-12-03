// Small compatibility helpers for the public SillyTavern extension context.
// Current SillyTavern exposes `eventTypes`; older builds used `event_types`.
// Keep the extension working across both context shapes without guessing event
// names or importing private host internals.
export function getStEventTypes(context) {
    return context?.eventTypes || context?.event_types || null;
}
