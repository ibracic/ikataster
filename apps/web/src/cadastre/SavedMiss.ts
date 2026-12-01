export class SavedMiss extends Error {
  readonly snapshot?: string;
  constructor(snapshot?: string) { super("Not found in saved copy"); this.snapshot = snapshot; }
}
