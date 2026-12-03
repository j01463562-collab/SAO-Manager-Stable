// Native pointer-based drag fallback for the floating window.
// mainPanel._initDrag remains the primary handler; this is installed by the
// bootstrap so the shell stays movable even if a later UI module fails.

export function clampWindowPosition(x, y, width, height, viewportWidth, viewportHeight, topInset = 0) {
    const w = Math.max(90, Number(width) || 440);
    const h = Math.max(60, Number(height) || 300);
    const vw = Math.max(90, Number(viewportWidth) || 90);
    const vh = Math.max(60, Number(viewportHeight) || 60);
    const minX = Math.min(0, -(w - 90));
    const maxX = Math.max(minX, vw - 90);
    const minY = Math.max(0, Number(topInset) || 0);
    const maxY = Math.max(minY, vh - Math.min(60, h));
    return {
        x: Math.round(Math.min(maxX, Math.max(minX, Number(x) || 0))),
        y: Math.round(Math.min(maxY, Math.max(minY, Number(y) || minY))),
    };
}

export function installNativeWindowDrag(windowElement, {
    documentRef = globalThis.document,
    windowRef = globalThis.window,
    onCommit = () => {},
} = {}) {
    const header = windowElement?.querySelector?.("#gm_window_header");
    if (!windowElement || !header || !documentRef || !windowRef) return () => {};

    let drag = null;
    const originalCursor = header.style.cursor;
    const originalTouchAction = header.style.touchAction;

    const onPointerDown = event => {
        if (event.button !== undefined && event.button !== 0) return;
        const target = event.target;
        if (target?.closest?.(".gm_window_btn, button, input, select, textarea, a, [contenteditable='true']")) return;
        const rect = windowElement.getBoundingClientRect();
        // The narrow-screen layout is intentionally viewport-pinned.
        if (rect.width >= windowRef.innerWidth * 0.85) return;
        drag = {
            pointerId: event.pointerId,
            offsetX: event.clientX - rect.left,
            offsetY: event.clientY - rect.top,
        };
        header.style.cursor = "grabbing";
        try { header.setPointerCapture?.(event.pointerId); } catch { /* document listeners remain as fallback */ }
        event.preventDefault?.();
    };

    const onPointerMove = event => {
        if (!drag || (event.pointerId !== undefined && event.pointerId !== drag.pointerId)) return;
        const rect = windowElement.getBoundingClientRect();
        const topBar = documentRef.querySelector?.("#top-bar");
        const topInset = topBar?.getBoundingClientRect?.().height || 0;
        const pos = clampWindowPosition(
            event.clientX - drag.offsetX,
            event.clientY - drag.offsetY,
            rect.width,
            rect.height,
            windowRef.innerWidth,
            windowRef.innerHeight,
            topInset,
        );
        windowElement.style.left = `${pos.x}px`;
        windowElement.style.top = `${pos.y}px`;
        windowElement.style.right = "auto";
        windowElement.style.bottom = "auto";
    };

    const finish = event => {
        if (!drag || (event.pointerId !== undefined && event.pointerId !== drag.pointerId)) return;
        const rect = windowElement.getBoundingClientRect();
        drag = null;
        header.style.cursor = originalCursor;
        try { header.releasePointerCapture?.(event.pointerId); } catch { /* already released */ }
        onCommit({ x: Math.round(rect.left), y: Math.round(rect.top), w: Math.round(rect.width), h: Math.round(rect.height) });
    };

    header.style.cursor = "grab";
    header.style.touchAction = "none";
    header.addEventListener("pointerdown", onPointerDown);
    documentRef.addEventListener("pointermove", onPointerMove);
    documentRef.addEventListener("pointerup", finish);
    documentRef.addEventListener("pointercancel", finish);

    return () => {
        drag = null;
        header.removeEventListener("pointerdown", onPointerDown);
        documentRef.removeEventListener("pointermove", onPointerMove);
        documentRef.removeEventListener("pointerup", finish);
        documentRef.removeEventListener("pointercancel", finish);
        header.style.cursor = originalCursor;
        header.style.touchAction = originalTouchAction;
    };
}
