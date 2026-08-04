import type { TrustedPackBundleAuthorityDocument } from "../trustedPackAuthority.ts";
import { defineImmutableBuiltIn } from "../immutableBuiltInDefinition.ts";

export const PORTFOLIO_V27_PACK_IMPLEMENTATION_DIGEST = "sha256:d3f1b99c2fead957b3fcd45cb864e2d5adfd9d8ec517e540344a32dc9daf94bf";
export const PORTFOLIO_V27_PROVIDER_IMPLEMENTATION_DIGEST = "sha256:600b06d3070358a4462e809347a1191d9b2d3a8648db9c6292c5f117b2638ed7";
export const PORTFOLIO_V27_PROVIDER_CONFIG_DIGEST = "sha256:7894f26a21bbe4fe5a106f91b09603e8a8cb96954d6b37d5616090a0527df922";
export const PORTFOLIO_V27_ADAPTER_IMPLEMENTATION_DIGEST = "sha256:db599fdbfc3c051977a1fe7ea4556a56538349b8f35ab3a43e81191108eb06af";
export const PORTFOLIO_V27_EVALUATOR_IMPLEMENTATION_DIGEST = "sha256:a819389151f4d45611e07f72265feaadc3d036432b56c4f6b8e9a5668677ef0c";

export const portfolioTrackerV27Authority: TrustedPackBundleAuthorityDocument = defineImmutableBuiltIn<TrustedPackBundleAuthorityDocument>({
  "contractVersion": "1.0",
  "pack": {
    "ref": {
      "id": "portfolio-tracker",
      "version": "2.7.0",
      "contractVersion": "1.0",
      "implementationDigest": "sha256:d3f1b99c2fead957b3fcd45cb864e2d5adfd9d8ec517e540344a32dc9daf94bf"
    },
    "basePackRef": {
      "id": "portfolio-tracker",
      "version": "2.6.0",
      "contractVersion": "1.0",
      "implementationDigest": "sha256:59d09d1c1b8153be138db08140b8d1226492866e507d5091d158cbc7d6c0b05a"
    },
    "inheritedImplementationKeys": [
      "validateRecord",
      "reduceMemory",
      "projectMemory",
      "collectInput",
      "feedbackAdapter"
    ],
    "contractDigest": "sha256:e6f838c156fdf1aa14169114bb6ce2f8b3b5e10a6e68e70535fa50e7786d173c",
    "bundleDigest": "sha256:d3f1b99c2fead957b3fcd45cb864e2d5adfd9d8ec517e540344a32dc9daf94bf"
  },
  "providers": [
    {
      "id": "yahoo_finance_chart_context",
      "version": "1.0.0",
      "implementationDigest": "sha256:600b06d3070358a4462e809347a1191d9b2d3a8648db9c6292c5f117b2638ed7",
      "configDigest": "sha256:7894f26a21bbe4fe5a106f91b09603e8a8cb96954d6b37d5616090a0527df922",
      "sources": {
        "handler": [
          "sha256:87f47d69735b0daef68581bd30ad11e118d23f759e183b341de4db44c6b1ae61",
          "sha256:f9dae879f3a231ec781732a521749f9dc64539de1333fd9c266849d5aebd1255",
          "sha256:8f18a9b365e7390975a400084eabc96a5e810398c1140ad41e627ada94106317"
        ],
        "dependencies": {
          "deriveMarketUniverseV27": [
            "sha256:41bb28d529bbfef5621d00ef98f2f42c53021d371d6920fa509fb84102987747",
            "sha256:2884ba51929e44148ee1cadbfd93dbaeacdc645f0c93615649be7963226b5fca",
            "sha256:f619bd56176fa37bce3b1185449fcaefe385f944849083093cef2aacf99d3e14"
          ],
          "normalizedTextV27": [
            "sha256:c9fe350f34482b4952b8a9ed48e22777dd63529d2eb368caf4a22f2d8382efd4"
          ],
          "finiteNumberV27": [
            "sha256:17fa2165eadeee647ccfb8994eb64dbb54dec544d0e21dcd8e39f3c93cdafdbe"
          ],
          "isJsonContentTypeV27": [
            "sha256:7412af654a49861f089400094569cef1de004ce7fbad5e022d9f3ccc3f678f71"
          ],
          "parseYahooChartQuoteV27": [
            "sha256:3c1a873d146d9ab2532f086ea7fd76e7b340e78c81a7bfe4251641fe2e986f3e"
          ],
          "retryableStatusV27": [
            "sha256:beb5c5a845b17f72622e5e74d2e09bc0128008a33ef198161c7607f8c6fe316c"
          ],
          "statusErrorV27": [
            "sha256:9a97d5acc5798b1b5d0935774c02bef1f0408b528b8bbdad3eb1c47deed5dfb7"
          ],
          "operationWithinDeadlineV27": [
            "sha256:702af42cc03eac1fad50263002ddf1c1e6c4ae4bf0c7fbd1d17d71e9f35eb7b8"
          ],
          "acquireYahooQuoteV27": [
            "sha256:8b9985bff120a2ccb2ea9af18d6efc4014dbc34d8fd6d0d4adef17f3f1a2b6b6"
          ],
          "enrichQuoteResultV27": [
            "sha256:56ea878f78846828179e1a9f0fc7369231ac9ad2e1f70080ebfc9d89268de80e",
            "sha256:8bfd7d8e4146e52edf161735292815fa1fe255652d7cd32d8853f042d004c1bf",
            "sha256:f93330e81b221642da7c9f2d33e447dcdccb8240f564a364d6ec86daa7a02336"
          ],
          "derivePortfolioSymbolsV25": [
            "sha256:704ffeeda2dcfca4610b17d9851e817243ae2bf4b1095014474a8863109d8757",
            "sha256:7905f47de3d37ea2cce1592b75f9db6ced02c963fa451605ec1c9b84289bf9b3",
            "sha256:71a5ea07af2d51d5f79565aae896528d174b9badc12445e0adf267be576340a8"
          ],
          "readBoundedBodyV25": [
            "sha256:b7490cf7f9e8b65339c6673e0174c8fe7dca7cda034f66caa33e4b0c268aca10"
          ],
          "assertBoundedJsonV25": [
            "sha256:3377266629dcf46b5d8c8d3dc034befe859483af9ec0eec66076dbb4d3558ee5"
          ]
        }
      }
    }
  ],
  "adapters": [
    {
      "id": "portfolio_market_snapshot",
      "version": "portfolio-market-adapter-v5",
      "implementationDigest": "sha256:db599fdbfc3c051977a1fe7ea4556a56538349b8f35ab3a43e81191108eb06af",
      "sources": {
        "handler": [
          "sha256:3689ff8f9b329e2bb626f2b207132a37a07cc345f8de9e02b731463b964eeccd",
          "sha256:944b6784e7968b02f5a30165820fcf8ee0bc69419270181eca01fc004d4b1cf2",
          "sha256:65ae3a84190f55fce9c3505af5f5cce3f8105af27e3e67f5b77df99df89a3a09"
        ],
        "dependencies": {
          "isObjectV27": [
            "sha256:24d4eca2825741c04cbbf9d553f68f82bef821bdafd4303e1a5f7b6acdcaa35f",
            "sha256:b5c907953a32112ed7b20772a6f35ebebeeee1dd88b2911245345207dead266c",
            "sha256:91e15b2ed290dcc7dd9196fe0e6ac9257eb9baf94ee90f387ca511f92971c2f5"
          ],
          "hasExactProviderRefV27": [
            "sha256:b9a89e61455e4570ff4c1ff1d1fadef3fb0f538f6cf65282a7ccc7afde45d52e",
            "sha256:3026a3c085d4c6cb0b07a148a8d5564b64a003e9462e8fa512f2bb00e9e33aca",
            "sha256:9eabfcafac1ab5e02701b46e7b1743663f9d554ef3b3df06f20e4b7c261e1fb8"
          ],
          "translateServerInputForV26": [
            "sha256:59aeebb0d6d6265f9a021825e7aed218e275a2a881636ce94bf36cd24e3a06c6",
            "sha256:a2ef3b7cb7c61619064c2634d76963d859de61a3c10e74bdaf7b7288d3efd5ac",
            "sha256:a45a75adb9b03a50143f3989648308c0e3faee2e9553b1ec1da95e40b98344fc"
          ],
          "enrichMarketValueV27": [
            "sha256:8cdd005f6069cefc6a647f2d7a5da4bdf88e2602221190099e4271a457ac16b4",
            "sha256:be827d8ed38d6e69942d7b8a53c3ed19d7e7ff84f0e6e427f17df396077342f2",
            "sha256:43afbd520b509c2333f0b112ebf838c13fd96d882b8cf6a5ac6003d6680755fc"
          ],
          "marketIdentityV27": [
            "sha256:66bf573db1ac31c666fa15228c1d2d788af544000f29997f5e7687d6c33972eb"
          ],
          "translateEvidenceItemForV27": [
            "sha256:d3b2355425f0417600fc6b168c1970fc5dcc4441867e6b8d2aaea29d195f842c",
            "sha256:6c27cdde98592cae7b06023431f82f63f35267de43eda75536d616e6d78693b6",
            "sha256:caf33607346d9cfd114d804836a404a6d7176fa1d5cd17627be5e5f070888927"
          ],
          "portfolioMarketEvidenceV26": [
            "sha256:680bb2a1878b36449e362aa38a4fbeba9ec38c0f6058a2e575072caa756fd07c",
            "sha256:426fdce04ea6dc6c5f954ee61f08c26138bc946b4dbbe2ce876258d0689bf709",
            "sha256:7473e422a62c11c4670b30550dfcd6aa6f3acf4d8e0fc9ed736ed484bb8608b6"
          ]
        }
      }
    }
  ],
  "evaluator": {
    "id": "portfolio-publication-quality",
    "version": "2.4.0",
    "implementationDigest": "sha256:a819389151f4d45611e07f72265feaadc3d036432b56c4f6b8e9a5668677ef0c",
    "sources": {
      "handler": [
        "sha256:17f3661ec02b4ce49b49cb2e5f792e5a16d81241df7b16180c0dfcb21d6b5b3e",
        "sha256:2890c0c843e45b51e22b6cf3801be6b278b885ddce395e130c3143a50bf23cc0",
        "sha256:cfdd839f787bc8f2f7e61dc0a2dc7a9077b7d2d4bfe7d356fec76dd8470ff54f"
      ],
      "dependencies": {
        "isObjectV27": [
          "sha256:24d4eca2825741c04cbbf9d553f68f82bef821bdafd4303e1a5f7b6acdcaa35f",
          "sha256:b5c907953a32112ed7b20772a6f35ebebeeee1dd88b2911245345207dead266c",
          "sha256:91e15b2ed290dcc7dd9196fe0e6ac9257eb9baf94ee90f387ca511f92971c2f5"
        ],
        "hasExactAdapterRefV27": [
          "sha256:74f7a5d4954617869dbe7290f20f7a62cc71ee5c4313fe7958951a6af810fbdf",
          "sha256:5a0f79a60a2f27ca9e4b964d42d14f1d9a3ffc305f011e3b8c6ba058de7dc571",
          "sha256:d3cabb1c6bb4e65d3921e160818b4a84130696bb607620aca252870f94afc93c"
        ],
        "hasExactProviderRefV27": [
          "sha256:b9a89e61455e4570ff4c1ff1d1fadef3fb0f538f6cf65282a7ccc7afde45d52e",
          "sha256:3026a3c085d4c6cb0b07a148a8d5564b64a003e9462e8fa512f2bb00e9e33aca",
          "sha256:9eabfcafac1ab5e02701b46e7b1743663f9d554ef3b3df06f20e4b7c261e1fb8"
        ],
        "portfolioPublicationProvenanceViolationV27": [
          "sha256:9fb9c3ee0eb09a612aaea0880c967357dbf06b75a11cb2076607db1086147c55",
          "sha256:41c59396d479a3b67f4bed1047bee7eb5ae6caf1c99b0592cbc5cdff1b51e5e4",
          "sha256:e251051a32297df4d4abddd4fddc6f33f27c3dd6662bb7a358123f2081f6884f"
        ],
        "translateForV26": [
          "sha256:486eeec7a8eb1ade03dd84709db51d18d88816673929ce91bce019d6c0db505a",
          "sha256:94e12db44abdb35a5746d247597759421a1d9efcf376fc3b557f75a084594c19",
          "sha256:ea998e5195b5520808a53b6ff66042151b857ca2d0f8ed04ea2e3a5552590632"
        ],
        "translateViolationForV27": [
          "sha256:e8f4a7d7f57f96688d1d7ed8a1c5c96a7865822f096931a0940b8293b6d8b7bd",
          "sha256:35da54e60058be4852331cf2630d0faad31f0c29d8a47ed85344acf5e42804bd",
          "sha256:866433051f2ea9ee8254532517fb3951f72a12f475395b21038cbe40e6eb8537"
        ],
        "finiteNumberV27": [
          "sha256:17fa2165eadeee647ccfb8994eb64dbb54dec544d0e21dcd8e39f3c93cdafdbe",
          "sha256:e3864c4505f32a1bd40d0c7a1e9bffc2f203b90faa7bcb690033408e29ab3087",
          "sha256:3e6124aca6d850566e6496dc6bbdf8a871608a45ff657a3b846a53acb78be712"
        ],
        "nearNumberV27": [
          "sha256:0ab207c8ca02f7913377e7099c1a5e0cd4c5f31575fb010347abecc27721da17",
          "sha256:ed196c54c5ae889b66cde536d00695d545467d81470f69abef981dd1fa4ccc3b",
          "sha256:97c971d5e13306b745596b69147328d7f6a0ee2833c82f68c9c14ef45565618e"
        ],
        "portfolioNewsEvidenceViolationV27": [
          "sha256:6660d8c460fffcb0338def1771931e0df28affa893901ee9ca4e9a33aee88017"
        ],
        "portfolioReportSafetyViolationsV27": [
          "sha256:78b8871db3cc22557809b051db7380830e339f0a9a5ab9fe35dcd947949cee75",
          "sha256:ede68adba096b199d8698d9fa0bdf5cefe9a90dce1dd962bc30d6f6c8c26733e",
          "sha256:87a54f3d0f3d311ed5b6a78d9793d6d27ad35d306e15c1df918c2f9f75ba8a88"
        ],
        "parseItTrendFeed": [
          "sha256:9ebb16dcf5bb683f5b0b6103442562b64d44108ec0279afaa6af5af91c1d7ff8"
        ],
        "portfolioPublicationEvaluatorV26": [
          "sha256:d3f68db3197419597c54d1bc400fe36574fbb6fc95197575416bf4d459c629cf",
          "sha256:f874c600493f4cc495453d4354f9c20a852e0fe54f5104da04bd67b81d1b743e",
          "sha256:31dd16efb4b938deab18314e19b39d6f9fec86f880c7633c8b95d6feba148944"
        ]
      }
    }
  }
}, "portfolio-tracker@2.7.0 authority");
