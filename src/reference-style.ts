export const FOCUS =
  "focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-azure-700 dark:focus-visible:outline-azure-300";

const BUTTON_BASE =
  "inline-flex shrink-0 items-center gap-2 rounded-lg border font-sans text-sm/4 font-medium whitespace-nowrap transition-colors select-none not-disabled:cursor-pointer disabled:cursor-not-allowed focus-visible:outline-2 [&>svg]:size-4 [&>svg]:shrink-0";

export const PRIMARY_BUTTON =
  `${BUTTON_BASE} px-2.5 py-2 border-transparent bg-blue-500 text-white shadow-sm outline-blue-500 focus-visible:outline-offset-2 not-disabled:hover:bg-blue-400 disabled:bg-blue-500/50`;

export const OUTLINE_BUTTON =
  `${BUTTON_BASE} px-2.5 py-2 border-steel-500 bg-steel-50 text-ink-700 shadow-sm outline-azure-700 dark:outline-azure-300 focus-visible:outline-offset-2 not-disabled:hover:bg-steel-200 disabled:border-steel-500/50 disabled:bg-steel-50/50 disabled:text-ink-700/50 dark:border-white/10 dark:bg-white/5 dark:text-white dark:not-disabled:hover:bg-white/10 dark:disabled:border-white/5 dark:disabled:bg-white/2.5 dark:disabled:text-white/50`;

const GHOST_BASE =
  `${BUTTON_BASE} border-transparent text-ink-700 not-disabled:hover:bg-steel-200 disabled:text-ink-700/50 dark:text-white dark:not-disabled:hover:bg-white/5 dark:disabled:text-white/50`;

export const GHOST_BUTTON =
  `${GHOST_BASE} px-2.5 py-2 outline-azure-700 dark:outline-azure-300`;

const GHOST_ICON_BASE = `${GHOST_BASE} justify-center p-2`;

export const GHOST_ICON_BUTTON =
  `${GHOST_ICON_BASE} outline-azure-700 dark:outline-azure-300`;

export const ICON_GHOST_BUTTON = `${GHOST_ICON_BASE} outline-lime-500`;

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

// Shared typography; spacing and size are set at each call site.
export const DOCS_PROSE =
  "prose max-w-2xl text-pretty font-serif dark:prose-invert wrap-anywhere " +
  "prose-code:before:content-none prose-code:after:content-none " +
  "prose-a:text-azure-700 dark:prose-a:text-azure-300 prose-a:underline " +
  "prose-a:decoration-current/50 prose-a:decoration-dotted " +
  "prose-a:hover:decoration-current prose-a:hover:decoration-solid " +
  "prose-a:focus-visible:outline-2 prose-a:focus-visible:outline-offset-1 " +
  "prose-a:focus-visible:outline-azure-700 dark:prose-a:focus-visible:outline-azure-300";
