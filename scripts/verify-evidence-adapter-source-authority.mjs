import { verifyInitialTrustedPackRuntimeSourceAuthorities } from "../lib/domainRegistry.ts";
import {
  verifyBuiltInEvidenceAdapterSourceAuthority,
} from "../lib/evidenceFabric.ts";

verifyBuiltInEvidenceAdapterSourceAuthority();
verifyInitialTrustedPackRuntimeSourceAuthorities();
