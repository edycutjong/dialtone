/** The names a caller uses, and the addresses they stand for. */

export interface Label {
  name: string;
  address: string;
  /** Added over the phone and not paid yet. The first read-back adds the end of the address. */
  unproven: boolean;
}

export class Labels {
  private readonly byName = new Map<string, Label>();

  constructor(known: Record<string, string> = {}) {
    for (const [name, address] of Object.entries(known)) this.add({ name, address, unproven: false });
  }

  find(name: string): Label | undefined {
    return this.byName.get(name.toLowerCase());
  }
  add(label: Label): void {
    this.byName.set(label.name.toLowerCase(), label);
  }
  forget(name: string): void {
    this.byName.delete(name.toLowerCase());
  }
  all(): Label[] {
    return [...this.byName.values()];
  }
}
