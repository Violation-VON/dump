/** Sanitised HTML and plain-text summary for a package or type. */
export interface DeclarationDocumentation {
  html: string;
  summaryText: string;
}

/** Sanitised Markdown fragments for a member's summary and optional details. */
export interface MemberDocumentation {
  summary: string;
  detail?: string;
  params?: Map<string, string>;
  returns?: string;
}
