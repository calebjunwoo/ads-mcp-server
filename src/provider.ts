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
  /** Like listAccounts, but a failing channel is reported instead of hiding the channels that work. Throws only when every channel fails. */
  listAccountsPartial?(channel?: Channel): Promise<{ accounts: Account[]; errors: Array<{ channel: Channel; message: string }> }>;
  fetchRows(query: RowQuery): Promise<Row[]>;
}
