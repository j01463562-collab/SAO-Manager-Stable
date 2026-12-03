// SAO Quick Battle narration queue — the one-shot indirection between the
// journal and the prompt-injection channel. A battle is marked narrated only
// after its history block was actually handed to SillyTavern's prompt slots
// (or returned by the legacy macro), not merely because a generation started.

let _queuedNarration = "";
let _deliveryPending = false;
let _delivered = false;

export function queueSaoQuickNarration(text) {
    const clean = String(text || "").trim();
    if (!clean) return;
    _queuedNarration = clean;
    _deliveryPending = false;
    _delivered = false;
}

// Drain: returns and clears the queued block. This records an ATTEMPT only;
// the native SillyTavern setter must confirm success before narration is done.
export function drainSaoQuickHistory() {
    const text = _queuedNarration;
    _queuedNarration = "";
    if (text) _deliveryPending = true;
    return text;
}

export function confirmSaoQuickNarrationDelivery() {
    if (!_deliveryPending) return false;
    _deliveryPending = false;
    _delivered = true;
    return true;
}

// Read once after the assistant reply arrives. A failed/disabled injection
// leaves the encounter pending so the next normal prompt can try again.
export function consumeSaoQuickNarrationDelivery() {
    const delivered = _delivered;
    _delivered = false;
    return delivered;
}

export function hasQueuedNarration() {
    return _queuedNarration.length > 0;
}
