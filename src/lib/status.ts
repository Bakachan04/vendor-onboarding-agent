// Submission statuses (SPEC.md §5). Strings are shown to people as-is.
export const STATUS = {
  received: "Received",
  running: "Running checks",
  approved: "Approved",
  awaitingSignoff: "Approved — awaiting sign-off",
  pendingVendor: "Pending — awaiting vendor",
  pendingSecurity: "Pending — security review",
  pendingInternal: "Pending — internal review",
  rejected: "Rejected",
  skeleton: "No decision (skeleton)",
} as const;
export type SubmissionStatus = (typeof STATUS)[keyof typeof STATUS];
