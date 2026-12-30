export interface ParkedCall {
    args: any;
    /** The candidate id this call is waiting for. */
    id: string;
    settle: (result: any) => void;
}
export declare function createPendingSlot(): {
    /** Parks a call. A call that was still waiting is superseded: it settles with an empty result. */
    park(call: ParkedCall): void;
    /** The parked call, removed from the slot, once the model it waits for is selected and ready. Otherwise null. */
    takeIfReady(selectedId: string | undefined, ready: boolean): ParkedCall | null;
    /** The model it waits for failed to start: settle it with that error instead of waiting for a readiness that will not come. */
    fail(selectedId: string | undefined, error: unknown): void;
    /** cancel() and unmount: the call settles empty, without running when the model arrives later. */
    cancel(): void;
    readonly waiting: boolean;
};
/**
 * Tells a call that is still being routed whether it still matters. Routing is asynchronous, so two things can happen before it ends:
 * cancel() has nothing to cancel yet (no call is parked), and an older call can finish routing AFTER a newer one. A call is stale when
 * a cancel (or unmount) happened since it started, or when a newer call has started: the newest call wins, as for a parked one.
 */
export declare function createGenerationGuard(): {
    /** Take at the start of a call. */
    begin: () => {
        epoch: number;
        serial: number;
    };
    /** True when a cancel happened since `begin()` returned `ticket`, or a newer call has begun. */
    stale: (ticket: {
        epoch: number;
        serial: number;
    }) => boolean;
    cancel: () => void;
};
