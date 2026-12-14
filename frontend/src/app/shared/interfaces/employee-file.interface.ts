/** A copy of a military registration document in the card (п. 37, 38) — never the file itself. */
export interface EmployeeFile {
  id: string;
  kind: 'VOD_COPY';
  filename: string;
  mime: string;
  size: number;
  createdAt: string;
}

/** «Ознайомлені з правилами»: how many cards got the date, how many had it already. */
export interface RulesAcknowledgeResult {
  updated: number;
  unchanged: number;
}
