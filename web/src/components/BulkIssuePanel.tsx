import { useState } from "react";

/** Bulk issue lives in its own commit; placeholder keeps commit 1 buildable. */
export function BulkIssuePanel(_props: { onCompleted: () => void }) {
  const [open] = useState(false);
  return open ? null : null;
}
