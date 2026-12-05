import type { EntryMode } from "@shared/types";

export const ENTRY_OPTIONS: Array<{ value: EntryMode; label: string }> = [
  { value: "approvalRequired", label: "Approval required" },
  { value: "anyoneWithLink", label: "Anyone with the link" },
  { value: "linkDisabled", label: "Link access disabled" },
];

/** U-01 adopted default, stated plainly so disabling links never looks like an approval bypass. */
export const ENTRY_HELP: Record<EntryMode, string> = {
  approvalRequired: "Everyone (link, code or nearby) needs host approval and must be within 100 m of the host.",
  anyoneWithLink: "No approval needed, but everyone must still be within 100 m of the host on first join.",
  linkDisabled: "Links stop working. Code and nearby entry still need host approval and 100 m proximity.",
};
