export const FOCUS =
  "focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-azure-700 dark:focus-visible:outline-azure-300";

export const LINK_DECORATION =
  "underline decoration-current/50 decoration-dotted hover:decoration-current hover:decoration-solid";

export const ROW =
  "border-t border-steel-500 first:border-t-0 even:bg-steel-50 dark:border-ink-500 dark:even:bg-ink-900";

// Static pages use :target; dynamically rendered changelog rows use the
// synchronised fragment attribute instead. The styling is otherwise shared.
export const MEMBER =
  `font-bold ${FOCUS} before:mr-0.5 before:text-steel-700 dark:before:text-steel-600 before:opacity-0 before:content-['#'] ${LINK_DECORATION} group-hover:before:opacity-100 group-[:is(:target:not([data-changelog-member]),[data-member-target])]:before:opacity-100`;

export const MEMBER_ROW =
  `group [&:is(:target:not([data-changelog-member]),[data-member-target])]:bg-straw-100 dark:[&:is(:target:not([data-changelog-member]),[data-member-target])]:bg-straw-900 ${ROW}`;
