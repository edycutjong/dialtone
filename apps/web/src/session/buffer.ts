/** The Stellar libraries expect Node's Buffer. This has to load before them. */
import { Buffer } from "buffer";

globalThis.Buffer ??= Buffer as unknown as typeof globalThis.Buffer;
