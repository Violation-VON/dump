/** Sanitised Markdown fragments for a member's summary and optional details. */
export interface MemberDocumentation {
  summary: string;
  detail?: string;
  params?: Map<string, string>;
  returns?: string;
}
