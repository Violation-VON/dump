/** Sanitised full description and first-paragraph summaries for a package or type. */
export interface DeclarationDocumentation {
  html: string;
  summary: string;
  summaryText: string;
  version?: string;
}

/** Sanitised Markdown fragments for a member's summary and optional details. */
export interface MemberDocumentation {
  summary: string;
  summaryText?: string;
  version?: string;
  detail?: string;
  params?: Map<string, string>;
  returns?: string;
}
