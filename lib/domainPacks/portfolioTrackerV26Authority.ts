import { portfolioTrackerV25Authority } from "./portfolioTrackerV25Authority.ts";
import type { TrustedPackBundleAuthorityDocument } from "../trustedPackAuthority.ts";
import { defineImmutableBuiltIn } from "../immutableBuiltInDefinition.ts";

export const PORTFOLIO_V26_PACK_IMPLEMENTATION_DIGEST = "sha256:59d09d1c1b8153be138db08140b8d1226492866e507d5091d158cbc7d6c0b05a";
export const PORTFOLIO_V26_ADAPTER_IMPLEMENTATION_DIGEST = "sha256:761616c7aa67e4cefdfd60fa43bf7c1bcbac127807083d75a4c2890df4102506";
export const PORTFOLIO_V26_EVALUATOR_IMPLEMENTATION_DIGEST = "sha256:71306fda863fed02b5d23876d466226bc3c431a3413a6b93c64ae86f9bff0d28";
export const PORTFOLIO_V26_XKRX_IMPLEMENTATION_DIGEST = "sha256:8f68d7b5b9fdf1bbfd5be8f2b78a7037b3cc0fead0028dc6527706579ab71dea";
export const PORTFOLIO_V26_XNYS_IMPLEMENTATION_DIGEST = "sha256:4b65f866e8b7800b3d6bd5f483405b6d2c66ee1ff921047b6ca112efdf35857a";

export const portfolioTrackerV26Authority: TrustedPackBundleAuthorityDocument = defineImmutableBuiltIn<TrustedPackBundleAuthorityDocument>({
  contractVersion: "1.0",
  pack: {
    ref: {
      id: "portfolio-tracker",
      version: "2.6.0",
      contractVersion: "1.0",
      implementationDigest: PORTFOLIO_V26_PACK_IMPLEMENTATION_DIGEST,
    },
    basePackRef: portfolioTrackerV25Authority.pack.ref,
    inheritedImplementationKeys: ["validateRecord", "reduceMemory", "projectMemory", "collectInput", "feedbackAdapter"],
    contractDigest: "sha256:ae7b75070bbf1467dc6b3e112f61ef08d23568b59aa5819691f81361378f4ad2",
    bundleDigest: PORTFOLIO_V26_PACK_IMPLEMENTATION_DIGEST,
  },
  providers: portfolioTrackerV25Authority.providers,
  adapters: [{
    id: "portfolio_market_snapshot",
    version: "portfolio-market-adapter-v4",
    implementationDigest: PORTFOLIO_V26_ADAPTER_IMPLEMENTATION_DIGEST,
    sources: { handler: [
      "sha256:426fdce04ea6dc6c5f954ee61f08c26138bc946b4dbbe2ce876258d0689bf709",
      "sha256:7473e422a62c11c4670b30550dfcd6aa6f3acf4d8e0fc9ed736ed484bb8608b6",
      "sha256:680bb2a1878b36449e362aa38a4fbeba9ec38c0f6058a2e575072caa756fd07c",
    ], dependencies: {
      isObjectV26: [
        "sha256:107bee388c4a28af94166ec827f5bb14a0bbe0c9d55cab62c88bdfc894386daa",
        "sha256:5b41cd0c1a6d6117ebe12d419df1e1cd6d72874ea22ebdca3e2b1604b6c80599",
        "sha256:236d8d310cd27256fc342ca9a4435014cb5ff18dc66702f6462473d883ee97c6",
      ],
      hasExactProviderRefV26: [
        "sha256:bd1e5f4394e6bb6ec77a69d44a4a882a7d246d2a25b8be8a575ea0b093cd26e7",
        "sha256:a89e0564286fffb72ec4012a8e93dea96c7943949016880d2feca3af7c00ad9d",
        "sha256:67301666d26495c47b90be9e3fff3b34955562653daec5ee92f0b76c5a2bfa2d",
      ],
      translateServerInputForV25: [
        "sha256:752c84070d7b12e8b63e735c402644fddff37f96a4d0760f3bf0137ef2131819",
        "sha256:455cdc7300b06b549395891c231ba0db0612dfc5c2bd172435e600aeab0e2f2b",
        "sha256:4c1cbc0e48c8999e65a487a51e449f1e9ff508b4a56aef59e04a8e3d632b0190",
      ],
      translateEvidenceItemForV26: [
        "sha256:4eb14580d5aca4850c5179b72612d54f645efb98ac37d800e66300d4fa08afc5",
        "sha256:b2b8b78d5f9ed103c713849e6e89a816bb00b20be99b54d1c6323ca0052de9ee",
        "sha256:4136c6c651f357d733bab5eff22ec5897389195291729d8ac73e3fd4867187a2",
      ],
      portfolioMarketEvidenceV25: [
        "sha256:bf025972f8498c6c3f4b8f524aead0f4e4322a2c97ceb3d01bbe7776e5b35508",
        "sha256:a69b6b6b3a9d601a4bcc14fd352007d6032ebb771aafd0476bb7bfd24bcb0912",
        "sha256:eba5f995b03d0f475479f533a369d5e5448477b4fdce70e02c4505b0e249ae92",
      ],
    } },
  }],
  calendars: [{
    id: "xkrx_official_sessions",
    version: "2026.1",
    implementationDigest: PORTFOLIO_V26_XKRX_IMPLEMENTATION_DIGEST,
    sources: {
      handler: [
        "sha256:cb1cb66a6fba57d03f28a07989869968b6b38a71e4d6d890e0a14e12fb0cf5d4",
        "sha256:7993baacb444e48b9b2cf2f4d1c88aa500ccada3d405f13f38004ef591369145",
        "sha256:3b697cea2ab8b4336f9c709652db036f40e2b3109e26f7556617addd80d5a8c4",
      ],
      dependencies: {
        utcWeekday: [
          "sha256:d420315ed086fe392b5735d822dcc638b45a8294aa4aad2d44142f2e9f03ac90",
          "sha256:5b4b6316cd0efad4c3c223a77cb0d7f2c7d07009796647b95bc95c3dedfe55e8",
          "sha256:9cdb93d291de1feb34305e091aaa99e3c4fbb12c37f223375e81be4c5daa5b74",
        ],
      },
    },
  }, {
    id: "xnys_official_sessions",
    version: "2026-2028.1",
    implementationDigest: PORTFOLIO_V26_XNYS_IMPLEMENTATION_DIGEST,
    sources: {
      handler: [
        "sha256:b179afbd89e795e9d31fe543f7c4908f4e5a8dd7d441758b8c4c6dc9499e0527",
        "sha256:5aafd0a5e3c50ee40a9bf3dc877dc7e3d458d39c290687a4eb73bfec871ab586",
        "sha256:557603a9fbc7ffd19abb62eb5dcaa06e2ec540c6afbde74d2cfd3a7fa767d317",
      ],
      dependencies: {
        utcWeekday: [
          "sha256:d420315ed086fe392b5735d822dcc638b45a8294aa4aad2d44142f2e9f03ac90",
          "sha256:5b4b6316cd0efad4c3c223a77cb0d7f2c7d07009796647b95bc95c3dedfe55e8",
          "sha256:9cdb93d291de1feb34305e091aaa99e3c4fbb12c37f223375e81be4c5daa5b74",
        ],
        timeMinutes: [
          "sha256:be876a24acdfcfce4c38e3ebbd4e86f4a0485581fa314e3350a3ac179b2f2427",
          "sha256:ab4ff4a5b32f3ab536eab57ca5e0d0dba2166f487a4ad633f0c4a77c9aeed0d4",
          "sha256:ec79f3602947ac5008af3cf81a3624a0f409b12dfa8ff850cf82d4a8cbb323a1",
        ],
        minuteTime: [
          "sha256:d80df723c0d6538490497e1bdc203eb700057a2b3c21ec290d8e8102b17576a4",
          "sha256:94c421489fe7fe278f6e3c4a77f8dea19d1f3ee0534b91d2f753860d86e97e51",
          "sha256:90266616984e55f6fa4a3cb532a1af9762db3db68b7fe4211bcd8f930241c216",
        ],
        closeRelativeEarlyTime: [
          "sha256:cbe8db14cdec0ccfdb136998f4dbd4a85ad43686f12daddb7f43305e89554f89",
          "sha256:0a824c49ed85eeca1e924a87dae076a02b2e04159abb1c1352e0abbc0964fb90",
          "sha256:5c26db503717ad9cc17d013f46fa316b47fb31ec1c1901035686400529f953b2",
        ],
      },
    },
  }],
  evaluator: {
    id: "portfolio-publication-quality",
    version: "2.3.0",
    implementationDigest: PORTFOLIO_V26_EVALUATOR_IMPLEMENTATION_DIGEST,
    sources: { handler: [
      "sha256:f874c600493f4cc495453d4354f9c20a852e0fe54f5104da04bd67b81d1b743e",
      "sha256:31dd16efb4b938deab18314e19b39d6f9fec86f880c7633c8b95d6feba148944",
      "sha256:d3f68db3197419597c54d1bc400fe36574fbb6fc95197575416bf4d459c629cf",
    ], dependencies: {
      isObjectV26: [
        "sha256:107bee388c4a28af94166ec827f5bb14a0bbe0c9d55cab62c88bdfc894386daa",
        "sha256:5b41cd0c1a6d6117ebe12d419df1e1cd6d72874ea22ebdca3e2b1604b6c80599",
        "sha256:236d8d310cd27256fc342ca9a4435014cb5ff18dc66702f6462473d883ee97c6",
      ],
      hasExactAdapterRefV26: [
        "sha256:13376509f424a50b3ee4c5a51af15b1f50b2a2728d81f25a83e5fe425da8fded",
        "sha256:13d4f6e70e29715fb087a15a9568083793c994c891faa035a4416d3db930196b",
        "sha256:200bf792044590754fc0ef65c239d460a0efbca8f74b9abd788dfe1e36b31c59",
      ],
      hasExactProviderRefV26: [
        "sha256:bd1e5f4394e6bb6ec77a69d44a4a882a7d246d2a25b8be8a575ea0b093cd26e7",
        "sha256:a89e0564286fffb72ec4012a8e93dea96c7943949016880d2feca3af7c00ad9d",
        "sha256:67301666d26495c47b90be9e3fff3b34955562653daec5ee92f0b76c5a2bfa2d",
      ],
      portfolioPublicationProvenanceViolationV26: [
        "sha256:1a6971ae092368a0070154b8fc360c8ab32f35edfa3755f58fa613716e0bd455",
        "sha256:ed7d487d55d979f4ffc19567f458960af35fde0825b153c3175cc46838ff19ed",
        "sha256:a3963b3a8cdbeafd3effe5252d55cd8b3d4a06526f54e5efcf22bddd5237303c",
      ],
      translateForV25: [
        "sha256:986bbbf991ebe4734450d107cde20062860683568cd1b66201d1a87e8794d4e4",
        "sha256:daaa3ee5800d047c7d3e7b36482523be7b0d934d1cc30ae45de163fe61abb622",
        "sha256:22cae209aa9a2c121c1c58a687a7e7948fe3ddee0ba738e37c2aa1533cc02e1e",
      ],
      translateViolationForV26: [
        "sha256:dbe1d85cfbb63e68881b475b7329a3ca16a0eac5b4df38381aa805e35167d668",
        "sha256:cffa695ce63e93e61f58de34dfad45b3357e7ef739c9f9bc748321eb857039fd",
        "sha256:ab3233f74c747784c131bac05339a812231ebd0af39e7ef8a6c4c6f53bb571d5",
      ],
      portfolioPublicationEvaluatorV25: [
        "sha256:dedc74f141a2ddcee0fbe538033cd1a647fa17a1aa729b04776f4a4fc72e0b2c",
        "sha256:98a13eb4aaf6e577c29093aef54044a85eeac8b109e6a57eedc365ed03af65e9",
        "sha256:ebb8fcee23f3c647c35915338071f528d61bcfad7b3ef70006d6a78bac769e56",
      ],
    } },
  },
}, "portfolio-tracker@2.6.0 authority");
