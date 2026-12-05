import type { Channel, Row } from "./types.js";

export interface Account {
  channel: Channel;
  id: string;
  name: string;
  currency: string;
}

export interface RowQuery {
  channel: Channel;
  accountId: string;
  startDate: string;
  endDate: string;
}

/** The only thing the tools know about where data comes from. Read-only by construction. */
export interface Provider {
  /** Channels switched off because their credentials are missing. */
  disabled?: Channel[];
  listAccounts(channel?: Channel): Promise<Account[]>;
  fetchRows(query: RowQuery): Promise<Row[]>;
}
