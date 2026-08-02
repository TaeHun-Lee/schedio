import type { TrustedPackBundleAuthorityDocument } from "../trustedPackAuthority.ts";
import { defineImmutableBuiltIn } from "../immutableBuiltInDefinition.ts";

const providerSources = {
  handler: ["sha256:eee2bcae3843298154c6c4d2b29cea9ab16067fa51a650b31f6b723c51ae0a71", "sha256:2eb375dfecb5dda2b34266454a6f21db9ab87f012f14ea835ece6bca124bf22a", "sha256:e98d0d0bd9074d6a25294ef2f94653303b0f6547f59ca03a4cb1c92e6483739f"],
  dependencies: {
    normalizedText: ["sha256:2f48726d6e1a32ba8642b0ffe34918828c967cc78b3ea69e05d9becb249652b6", "sha256:92e2be040e119bc651f845a8d32b3aa5a965a46f9c215edbc521d6afb206230e", "sha256:1fcc8f2044c364585c9e79a1b907a798d035b8534506c9197a590afb92e1e374"],
    providerSymbol: ["sha256:53433e083dfecd1ef807b87cffe14895de812b1c16557fde31c82abf1a6f7193", "sha256:6061abe2b05e10262be01c0a89618dc74d026e3d050ee0a76e97b8a8d315fc62", "sha256:3b89b55843e616329f2083026f07aa890aaac88b223ba98f469fb0cb60b8f36e"],
    derivePortfolioSymbols: ["sha256:7905f47de3d37ea2cce1592b75f9db6ced02c963fa451605ec1c9b84289bf9b3", "sha256:704ffeeda2dcfca4610b17d9851e817243ae2bf4b1095014474a8863109d8757", "sha256:71a5ea07af2d51d5f79565aae896528d174b9badc12445e0adf267be576340a8"],
    cancelReader: ["sha256:ddda058ab0d5acf594c49f18f5678ff02ce40ee4a9d53473d7002b560b994e51", "sha256:595f9a57f23b56366249f428fd5edaa3ad8806425593f97d6b585058bb47c6fc", "sha256:ced99f4949225323f3e5d54079d49cf81f3f8fc5ee1aa5cd910be9a0e956e4ca"],
    readBoundedBody: ["sha256:95ef7b983bb473647494d709dd87eca2f605f4edf2032a35595273e880ad29a5", "sha256:b7490cf7f9e8b65339c6673e0174c8fe7dca7cda034f66caa33e4b0c268aca10", "sha256:4c15adc1578f0209f11a637313d784092cb8967a30f3cc4b4c37fec5cad5d39c"],
    assertBoundedJson: ["sha256:0ac3801f74ef339f167d162097a8beee71ef6a979d586c35d8a9a98363e2a91a", "sha256:3377266629dcf46b5d8c8d3dc034befe859483af9ec0eec66076dbb4d3558ee5", "sha256:1f1a144a43620974731c8d8d01ba51ab60415dcfe0d7d8d19b679719ae1fa818"],
    numberValue: ["sha256:bead9e8343140f3d985501aa316e90b0a1e662dd97ce44c891a96e2060e62010", "sha256:646687c9b432233c81a87232121b781f14792b8402f75dd2d09025c4036db4d6", "sha256:c52ccf6c97d84622c368708e1f250c182c0a2bcc9dea8f2bffcadfca75211b85"],
    instantValue: ["sha256:40d702606824bf0d031d969daa0907b4b888332805154825d82ab7804762a821", "sha256:98958aeb68bc9b540c5b5cd8ea671e42082166162d2f0b95174108d033e3765b", "sha256:a6a66261c18a154412204d1d35cf627bb0fbe7f31d2000b2d400f5f4fb4e5971"],
    parseQuote: ["sha256:2880f7a1ebb6df43f03dee196f8094636bc83146eea8096e5f3079d9c45781eb", "sha256:c0a414319454ae3404b0aac8c4c35c08cb7292df702646014b940f7e5b279e44", "sha256:812f10a68672e1ec9ec189b0aeb4630cc2838695b48508131c817aa14e6208ad"],
    retryableStatus: ["sha256:bac0950d55bc742d78f67ef9f468cce27dcf64555f43f6a127e48bc8c4d0e142", "sha256:a8fddb8f9998b633b287ab34a6d36e27f5603d345a6878e4a80c65dd19b38447", "sha256:53c39aa99a0244f78b0ad2d675d193bc7b67f91de70fffb213eb80a6b0f01f26"],
    statusError: ["sha256:7f491adb689031e5fd8e294ddfa08d342affe1a9127ca7b6356ad938eeb65ff4", "sha256:e54788b24cee5ad1e39257a430986d9393614f673b19a12b306e1ea9d0471ce7", "sha256:07c50dde97b7ac8a18172dfe2be2c432a7ad02bf207d31450d662657285f0778"],
    validParameterValue: ["sha256:ad83b5bebf408ec1f4fc154f5346823ae103a56fe02bc044af08363cb0edcea6", "sha256:9518e4efb8f0c6fd60c6fe8334d7b3aa7ffd977650ccfc58f5531060ecfe9066", "sha256:663469c7840455e750c8fd9577d962c26998bfaf76255e8e60afbbfb450781ba"],
    isJsonContentType: ["sha256:a668b4060994a543511dfe1804a3d62edbd100c5c95a20628d26c1fc09d189d3", "sha256:c10c7eef45f99326d67320bcb53d413b8382b4810829c3e0f41bbbaacdc46e62", "sha256:47b0c38e26ba88d497d64b6d9a5796ca798ef65974626aa32646fb1790e96c6f"],
    operationWithinDeadline: ["sha256:3993fdab92d6e3ea6c0ef2829d82822f0318b9bf08d66284bbd1162f86632213", "sha256:ad5b31fb01a4127dcf13a7f1a98e6d2167daaf416342053dd7cc34c1396dc018", "sha256:8675168b578901ad9b4bf3d0aab9f1e6639493e7fd6cf92cc2ccb0412c83dcc0"],
    acquireQuote: ["sha256:9f0a3d9677db2555da3712209c7ef99269b7106ea1cc8d730eb132166727bba0", "sha256:404366b12379f9cb8cd4af5ba2730978d3cdac3f08f26e47ed01e877a2fb44df", "sha256:b02d9d6b87ee0c99853e367255326476eeff29a71440021a27340ec7fe6a1e87"],
  },
} as const;

const adapterSources = {
  handler: ["sha256:bf025972f8498c6c3f4b8f524aead0f4e4322a2c97ceb3d01bbe7776e5b35508", "sha256:eba5f995b03d0f475479f533a369d5e5448477b4fdce70e02c4505b0e249ae92", "sha256:a69b6b6b3a9d601a4bcc14fd352007d6032ebb771aafd0476bb7bfd24bcb0912"],
  dependencies: {
    isObject: ["sha256:fcd2e0d3cdeb2fee6e70cc23da2735c5928b4ac28277b2d5f7aade366202f557", "sha256:249fcaf98fa71e79ebdaf3a3828b803db3afc27d42ea4f0b3f3c5067f36b214d", "sha256:5686f6f35386d912a291e03be42d615ead0633756d035f42c95bf575c0f0ac6a"],
    sameProviderRef: ["sha256:f33b1463f4c6788512799a4988dfdd93387b59de02d409e3f923321c6f26c4ab", "sha256:03c40d88948f6cfdbc924def8771bf614c7f8155fc7e0c6e18395b80c5ef26b2", "sha256:231416616e050602484820bf859f97fc4bd6caa0eadca7b287199bdd80e298cb"],
    sha256: ["sha256:ee863fdbbc7a19cdc141670a3b14be4d8ea60a0c6cf584836a5145434cbe9a89", "sha256:554d16292ff5bf57a79318f5b6023eadeed76a76656609200febd2a736119769", "sha256:134a934cb83764a9a21aafce759458fcbcc0776b0d855a2bb235f77b509c4767"],
    itemFreshness: ["sha256:a2cc76eeb43a53e2ce1dfb805162397cbf8770243fa807d31bbfb22626a5414e", "sha256:e57377b0fb364f43237b797cc11786b2a211faaea573be0f712e07a13df4939c", "sha256:8d7d6ee0feea22f9c7d2070e21e7548f381b0c391d34d0f73aaa85ff35c7e7e7"],
    missingItem: ["sha256:db5f4a04b78fe2a786c949ead99c99f0fa25c5667146fa1cf0643c4c0115468d", "sha256:6cb4b0269327560df1e7814042202934251f7f821bdbc529e1bc1f32ccf05688", "sha256:4c4510cb221b88f994fb56c26d198398e8472c937710d977164f11ae9ba79ed3"],
  },
} as const;

export const PORTFOLIO_V25_PROVIDER_IMPLEMENTATION_DIGEST = "sha256:cb5e37fc626746b42116b6e914e53e546e07b0f5e23bdf4fbe44081f2fe24416";
export const PORTFOLIO_V25_PROVIDER_CONFIG_DIGEST = "sha256:8cdcf8b873148cd67606183c3acc9799cb5c59dc273a1712d2cdc721ec0014f0";
export const PORTFOLIO_V25_ADAPTER_IMPLEMENTATION_DIGEST = "sha256:25be8d5941d599f855a635296b0523de0a57bdcc1928c3f867727a179fa5e5c3";
export const PORTFOLIO_V25_EVALUATOR_IMPLEMENTATION_DIGEST = "sha256:4ba386800e85bd8b3ed4381d45ea8d7ae2afc4e345e7f77e5923efc0855f85f0";
export const PORTFOLIO_V25_PACK_IMPLEMENTATION_DIGEST = "sha256:92a075a14f12075c4914991cdcfd7a0726e00055cc51787ff8230bfa6aa2b4e0";

export const portfolioTrackerV25Authority: TrustedPackBundleAuthorityDocument = defineImmutableBuiltIn<TrustedPackBundleAuthorityDocument>({
  contractVersion: "1.0",
  pack: {
    ref: { id: "portfolio-tracker", version: "2.5.0", contractVersion: "1.0", implementationDigest: PORTFOLIO_V25_PACK_IMPLEMENTATION_DIGEST },
    basePackRef: { id: "portfolio-tracker", version: "2.4.0", contractVersion: "1.0", implementationDigest: "sha256:85950e6eccb4d1fe8981e632b0c48b7f5fc490aafd212e882cd635765f92f56e" },
    inheritedImplementationKeys: ["validateRecord", "reduceMemory", "projectMemory", "collectInput", "feedbackAdapter"],
    contractDigest: "sha256:73b066ee7d488fcad9ebdf9e36c844630f32c05997e37b31e46e17ca6c0e865c",
    bundleDigest: PORTFOLIO_V25_PACK_IMPLEMENTATION_DIGEST,
  },
  providers: [{
    id: "twelve_data_quote",
    version: "1.0.0",
    implementationDigest: PORTFOLIO_V25_PROVIDER_IMPLEMENTATION_DIGEST,
    configDigest: PORTFOLIO_V25_PROVIDER_CONFIG_DIGEST,
    sources: providerSources,
  }],
  adapters: [{
    id: "portfolio_market_snapshot",
    version: "portfolio-market-adapter-v3",
    implementationDigest: PORTFOLIO_V25_ADAPTER_IMPLEMENTATION_DIGEST,
    sources: adapterSources,
  }],
  evaluator: {
    id: "portfolio-publication-quality",
    version: "2.2.0",
    implementationDigest: PORTFOLIO_V25_EVALUATOR_IMPLEMENTATION_DIGEST,
    sources: {
      handler: [
        "sha256:dedc74f141a2ddcee0fbe538033cd1a647fa17a1aa729b04776f4a4fc72e0b2c",
        "sha256:ebb8fcee23f3c647c35915338071f528d61bcfad7b3ef70006d6a78bac769e56",
        "sha256:98a13eb4aaf6e577c29093aef54044a85eeac8b109e6a57eedc365ed03af65e9",
      ],
      dependencies: {
        isObject: [
          "sha256:fcd2e0d3cdeb2fee6e70cc23da2735c5928b4ac28277b2d5f7aade366202f557",
          "sha256:249fcaf98fa71e79ebdaf3a3828b803db3afc27d42ea4f0b3f3c5067f36b214d",
          "sha256:5686f6f35386d912a291e03be42d615ead0633756d035f42c95bf575c0f0ac6a",
        ],
        translateForV24: [
          "sha256:347ecbf56b235fde10c2389b4fa8f17999b5e535d5472333aadf0262c0db6aab",
          "sha256:15afea0dbb01f65d824410838e2b7668e656435c68faab0757d372f71e7c7bd3",
          "sha256:22362f871a17f42886844cde52c1c4c390cad9ec7f0a04a033c7b29eee2c6061",
        ],
        translateViolation: [
          "sha256:96c34e9b2fb21c0eaffde0e5ff35778d8923f66ac9b05fe6f246a8beedd326c8",
          "sha256:4a3d4bfcea746a01f30f395b4c2713ac545689c0cf8a8cee44e3a3fbb902e8c0",
          "sha256:11b2356c14436e3dfc153295fb06d88ecef540cfa5232210471b9f8192d6b402",
        ],
      },
    },
  },
}, "portfolio-tracker@2.5.0 authority");
