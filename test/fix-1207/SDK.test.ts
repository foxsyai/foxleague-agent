// sdk-core 16.1.0 (7 Dec 2026). @multiversx/sdk-core 15.4.0 pulled in uuid 8.3.2, which holds GHSA-w5hq-g745-h8pq
// (moderate: a missing bounds check in v3, v5 and v6 when the caller passes a buffer). The agent never reached it
// (sdk-core called only uuid.v4 with random bytes of its own when it wrote a keystore; the agent writes none), but it
// was the last advisory the audit found in what ships. 16.1.0 drops uuid and @multiversx/sdk-transaction-decoder;
// its breaking changes (16.0.0: two renames in token minting and delegation) touch nothing the agent calls. 16.1.0
// checks wallet imports harder: a PEM must match its own public key and address label, a keystore needs address and
// bech32, a derivation index must be an integer.
//   SDK-1               package.json pins sdk-core 16.1.0, the lockfile carries the registry's integrity, no install
//                       script, no uuid and no sdk-transaction-decoder;
//   SDK-1 transactions  (control, computed on 15.4.0 and unchanged) twelve kinds of transaction the agent builds give
//                       the same bytes to sign, signature, hash, gateway JSON (signed or not) and the SDK's own plain
//                       object, which the relayed registration hands to FoxLeague's relay (syncTx, fusionMintTx and the
//                       match waiver have the shape of fusion: version 1, agent to agent, a data string);
//   SDK-1 message       (control) the message signature of the FoxLeague sign-in is the same;
//   SDK-1 keys          (control) the derived addresses, the address of a public key and the shards are the same;
//   SDK-1 files         (control) the PEM file 15.4.0 wrote for an imported team loads as before (the agent reads
//                       its own keys/<address>.pem at every start) and 16.1.0 writes the very same file, so an update
//                       that is undone reads it too; keystores 15.4.0 wrote still decrypt.
// The key is the public MultiversX SDK test wallet (alice, bob), as test/wallet.test.ts has it; no real key.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync, writeFileSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { Address, Mnemonic, Transaction, TransactionComputer } from '@multiversx/sdk-core'
import { deriveWallet, shardOf } from '../../src/wallet/wallet.ts'
import { loadImportedWallet, saveImportedKey, secretKeyFrom } from '../../src/wallet/imported.ts'
import * as tx from '../../src/executor/tx.ts'
import { MAINNET } from '../../src/config.ts'

const REPO = resolve(import.meta.dirname, '..', '..')
const read = (f: string): string => readFileSync(join(REPO, f), 'utf8')
const WORDS = 'moral volcano peasant pass circle pen over picture flat shop clap goat never lyrics gather prepare woman film husband gravity behind test tiger improve'
const alice = deriveWallet(WORDS, 0)
const bob = deriveWallet(WORDS, 1)
const sha = (b: string | Uint8Array): string => createHash('sha256').update(b).digest('hex')
const computer = new TransactionComputer()
const E18 = 10n ** 18n

// `npm view @multiversx/sdk-core@16.1.0 dist.integrity`, published by p0pe (MultiversX), as 15.4.0 was.
const SDK_CORE_1610 = 'sha512-MnnIkjgy7Y+jxtM0YaQnDKhYIU6zOy3FISe+FzqeBI+uc5D9KPfxq3A3zXnTKTSnh0syjg7dfUlXY2GDlI2oaQ=='

// What 15.4.0 computed with this code on 7 Dec 2026 (main 56bd068). The relayed registration's hash after the
// gateway JSON differs from its own hash on 15.4.0 too: toPlain fills the relayer's missing signature with zeros.
const GOLDEN = {
  txs: [
    {
      label: "shopPay",
      bytes: "c2ee4a398297228b75b697ace6a6c024f3c6bcb1d5d858fa6a0292912eb3d22d",
      signature: "707c9b2a7df28a6979fdc4aeffb6846a5128b6c473af1b0923198c185e3b38a932a5f4020bcfc5cfc3fb406b9498f1961f902e9e94ef7a7d1fdc75eb7bd71904",
      hash: "8b619eb85f166a87ecbed27ab00b5a874fca27ae6e19e6a6556d503860729f48",
      roundTrip: "8b619eb85f166a87ecbed27ab00b5a874fca27ae6e19e6a6556d503860729f48",
      plain: "349159f665e99ae52d1bf9ba84e7d479d2e18e4135364d4eb66bf3695014fba8",
      plainObject: "87d9fb0969380ea6625a6f7608e5edb671aca919cd8d0c7d23bef22563e06d59",
      unsigned: "20ca5e9c1020f4765c74ca2c499b2cadecf99cc79256b2d1ebde1226009c761d"
    },
    {
      label: "joinTournament",
      bytes: "741b78d209fce05cb61603fde8a3c0174ac549f5789f542baaa306205de9c7cd",
      signature: "a533c8b7d249289396704b874bdf4798bc76f3335ed0e79e78220512651db2c87a0ab46b92384a31f48f8836c841cd687b954707673114e050bf338ea7523e05",
      hash: "493d5131129ae297f86bd705a9f0abe7b80ea44f97a99e7e2037611705c92050",
      roundTrip: "493d5131129ae297f86bd705a9f0abe7b80ea44f97a99e7e2037611705c92050",
      plain: "47d9c4116f682959fde3a5af0a4fcc67bc5569083d7c18fc68349fd95e73260c",
      plainObject: "2b70df5f90073c3a53e8905f85bc1241c5169c8c1203dc9fd5cb0e2b1874b615",
      unsigned: "c1daf7f04f70cc57d7224a49b69aabe1b1a100c70cba444f7a7a76ffc608e376"
    },
    {
      label: "claimRefund",
      bytes: "e93608b0187a80bae845497897d91159136f95958e64ac0d4aecf631fd52cdcf",
      signature: "a8c5ae507981a31ca53580e870b378e978ca07d6e6124200046eb62676ee044776c32417f271a1b398ba909bdf58ddb8208014b763436dc43592590a4237a801",
      hash: "24169925902ddfc04668b95041aa58795ff19fdc01d52f5a27ca40a3572b324d",
      roundTrip: "24169925902ddfc04668b95041aa58795ff19fdc01d52f5a27ca40a3572b324d",
      plain: "53c244a434c7a99e57b21138f0af03cf2c07c5d047817f0f941eba092d752095",
      plainObject: "a864006d01688e06b7f113c5562b8671d32c2f89c54e1292def5f404ccc2855e",
      unsigned: "da5e3125a7b7326448b357dd617a9e5512716009a41e5d78c5ca3ea6f27aa9d0"
    },
    {
      label: "registerAndPay",
      bytes: "62068ddf9ca8f26597cd908bd6e0409806b3c9259b540187cf1d872129fdad0c",
      signature: "b03a5f98e3396ec13858138aaa34f3789a49c0cd517e0ec260d8df7e83414952f028a4242ca69d1ea9ed7893c298d2523eda6eee91a7b7921b5533d8f3a12200",
      hash: "d4e89249a9c610b83350285952d47f59dff80224d99edceb1630b2393646b0ed",
      roundTrip: "11a520c0c29186e5a40626dab736b33936afe15673e4f6d9f447662c28f1da71",
      plain: "3ee02695c1260c2589e109f69914b5cdbb912539f27747d449964e1512140e1e",
      plainObject: "c365cb14e0c4be82c362d3e22f92ac717f1b25906234dddefbf613efab9abf43",
      unsigned: "a3a311bb1b1393886ceeb9c885d1b6b41a8cf88bc9ec5d77d10e05b4934b6d3f"
    },
    {
      label: "registerAndPay",
      bytes: "1af84b4f51d5906edd8e72912ab8b061018dc7a692a6ca20359d8c789ecfc0b2",
      signature: "54af715ed59571de38c3afc93745cb70e905531bc74ed326ea4a38295cb2df345a58a0832263be9fbf2f9100ae5e269aaba471f27675fdf9630bdeb229e0430b",
      hash: "3ac7dca33130ad8edd36462bacdd5e3c2f3c999ec101f7c92d8937f022185326",
      roundTrip: "3ac7dca33130ad8edd36462bacdd5e3c2f3c999ec101f7c92d8937f022185326",
      plain: "833da23157365d3c2b23f4ac28bd9e7f7ee1466759ca6696de6c527fbf27fe2d",
      plainObject: "784c04bd5a4d6afc0f8d4163e900eab8a91ea5c43fd3459cdc1519fcc3f0b77a",
      unsigned: "236086e3276b4857247e6855e64aa6939061de9e82d2a2434eee5432248912e9"
    },
    {
      label: "composeTasks swap",
      bytes: "0f46406fea80ed3a4bd0310460e9b029ccf76861bc61d0f39928c1b2fee9a631",
      signature: "ddc0361b1870cf172a670281a87cfccd40424bc1bdacd25faeb1261a7ee8f59243fe9f1a6c395b2bac66e9a1a5cb4ec30ecfa3333bdb334b3bba436e2b9d840d",
      hash: "13feb788ecae2cc70c3242249ac47450ad40c134f14c6bb06afb4cbfbc525d31",
      roundTrip: "13feb788ecae2cc70c3242249ac47450ad40c134f14c6bb06afb4cbfbc525d31",
      plain: "607b21e870746506a26be7f4d05cd93812230bd62d6681f7e35841fe4e542894",
      plainObject: "0d5d522c495b9743087f2d30825085c8759246f682f089d7ea8b95fa06865fce",
      unsigned: "32fcf7e57f04bbe1d69d2ff43a3f5659c0698cf4476fddcad44828b94b699bf6"
    },
    {
      label: "pair swap (WEGLD)",
      bytes: "7cbe13cd39b1bfa429ae42044b26e3e5f1a732cb7abf08a15386610cc0ea3fdb",
      signature: "b16b4a77db7026030e739b3dbb05f26370fa51fd703d511c558719b8ff3fdd769d7c73a996266eaceb2b4c05213f4dbd735b33ab3262064acb03cd1e10099909",
      hash: "f9ca5d54bd156590982a7e32a1d273c1e4cb819e8f3af5199005e858308a8d35",
      roundTrip: "f9ca5d54bd156590982a7e32a1d273c1e4cb819e8f3af5199005e858308a8d35",
      plain: "cfa965e31332a95e95f9900cb229ed9387161522cad57ca4264affb7564aaf65",
      plainObject: "447f36101d75f22ea4df0489cfc67b090c4cd1186b0b6272b758012b88818969",
      unsigned: "dd5b63698ae56a6b4ec43b203cee7b12c4328227303d012b533049f3eaf5c868"
    },
    {
      label: "fusion",
      bytes: "c6526e16aaf3b7571e1ca2b2a777fc96679a3e40850722d911cc6812be0ebd6c",
      signature: "a2dfc16e26dff88cea9f9af458b066ff53d56e333dd826443f4adf927b89d87a26191024da6569c3a7aa1e787b309dfdd67e07620a5d40fdef34b92ee410540a",
      hash: "a033f9e3323e93cbb7daa02ef0c04b525cb53e35e4605d049b1350e7783612cd",
      roundTrip: "a033f9e3323e93cbb7daa02ef0c04b525cb53e35e4605d049b1350e7783612cd",
      plain: "7dcd4c8f18d2d2cafd5ca0c1d6dbfed4e0d90183dfc273c61ad5f82dddef1ae1",
      plainObject: "73f11cc833799c6c7bff465afa6a9191332770f0d25d6beea31c467c85de7d39",
      unsigned: "fd9dc2583dcd4972cd2175f0f8bd303edb37ed612edf2a3dd7fbd9631ce11c12"
    },
    {
      label: "payFusionCooldownWaiver",
      bytes: "b688a4d562b89db5a83b644f47773302df8f2cd8e22f888c3b1f27c67cc53bf0",
      signature: "66bd74a178da9044792aadaffd3ea5921959f050573463c93cf7da71dc9c0ea54301d54762b3d51c04cfed40cd1a8e8c11e315a46d67593af137b1b42f16bd0f",
      hash: "a8f731066a352684cc3ed44cf5720bbdef755f0a0160eeb63d501756bf97e302",
      roundTrip: "a8f731066a352684cc3ed44cf5720bbdef755f0a0160eeb63d501756bf97e302",
      plain: "f8d4f8cf203bcfa88775d877b8637bebe13d530afbaf7963d34ce8996f564e24",
      plainObject: "d275875aa52d7c5f5002aa2a24cbed377f979d2b825873bac85f04aa0240fdef",
      unsigned: "b0c6996618b647058e1455d765d72c681664154fc0ae7e6975632f8590e3ce68"
    },
    {
      label: "auctionList",
      bytes: "c76aaf0a09bd4962224c1676f471e63cb8f502b7819970fb61391c17774273b7",
      signature: "0fbc0ea64c53712b66eacf18c7f1db29de0ee268d50132495814a48ea8bbb3ca2b7ca43c6fb697f978defdb5c79a1520e131501b69cfc2ea9fd6b683b22f110b",
      hash: "286793d2c833ea7aa32608415273467d582c1a4baf6403ca309d42de16cb6ecf",
      roundTrip: "286793d2c833ea7aa32608415273467d582c1a4baf6403ca309d42de16cb6ecf",
      plain: "d7ce99e8fdfe856de91cfbb8c3070444880021d87565d12290c45160577566ea",
      plainObject: "48f57cf72dfcb001c6639f05c8a961224126dfb3d85b72c04591eb70f9c1c371",
      unsigned: "d856b6801cacaa66a335aab47208969e4ab140cec4e992be30426560f6f8661b"
    },
    {
      label: "auctionBid",
      bytes: "95431cb7c47b9b3edfca7e4f02d6bab6d2f8528bf42204fc34d4fc2a59c4d5b8",
      signature: "8b23ff30511163516a0438f975bb7b17b5f4aeddd330747c98721d839d0c28d0d0675cf3ec24700f8293c5d7a001de2c006b2afb0e313f843699600554fb0a0e",
      hash: "43472086af72d0023002183ac6cec495da272f56e4c27b707a3013701291f497",
      roundTrip: "43472086af72d0023002183ac6cec495da272f56e4c27b707a3013701291f497",
      plain: "b447d987ddada20740cd36655438a5393f20c473793790729f6f0a96f47b444f",
      plainObject: "37e54e40408e580517e63df82c1987acd965043c14955f731cc532dd1cc9f254",
      unsigned: "3a63a3a5808aa698b166006863464c799412abb2dd6f41620e186a39aa6d3d3c"
    },
    {
      label: "auctionCancel",
      bytes: "7a00e2923c309be6b2d71ab3c40db7a98180080603d7f265e8389491e272fcb2",
      signature: "a90559dfc1001992606e6fcfd6e61d869b2672ca086a2d0fec8ce1851a1c49c1b7522018338e34045e544ecabcafbf6f73ee3db8e7e1857022531068583ebb0f",
      hash: "bee5fcbdd8b246014203ade7eebd012b883cbf190242b3cff335c65b5222bb9d",
      roundTrip: "bee5fcbdd8b246014203ade7eebd012b883cbf190242b3cff335c65b5222bb9d",
      plain: "a149314ce79134f31d040fe92f3fc4c577647ae218cf006443a9d8395f571129",
      plainObject: "eb3e4c1d2b436b48c006027746b51bc66a004e5996c8883f3a6edfae600f2c2f",
      unsigned: "e6fd6487742c5d4e4933e3e97009899f014e385dc6037895f60226f6a57bb548"
    }
  ],
  message: "b91c0165c1f612c48dd78dec27774e42209118162fd1dd63828b47b62fe3d3795536e967176c2a2e1d8a70ceddabaa2b3ed1198ccf296a9a4b09500c6180f30f",
  addresses: [
    "erd1qyu5wthldzr8wx5c9ucg8kjagg0jfs53s8nr3zpz3hypefsdd8ssycr6th",
    "erd1spyavw0956vq68xj8y4tenjpq2wd5a9p2c6j8gsz7ztyrnpxrruqzu66jx",
    "erd1k2s324ww2g0yj38qn2ch2jwctdy8mnfxep94q9arncc6xecg3xaq6mjse8",
    "erd1wh3qtq5cg9ctpr89464czwrpxqw7l67g6zqmqn4nyqr6gnr4q9gq74hks7"
  ],
  pubkeyAddress: "erd1qyu5wthldzr8wx5c9ucg8kjagg0jfs53s8nr3zpz3hypefsdd8ssycr6th",
  shards: [
    1,
    0,
    1
  ],
  pem: "-----BEGIN PRIVATE KEY for erd1qyu5wthldzr8wx5c9ucg8kjagg0jfs53s8nr3zpz3hypefsdd8ssycr6th-----\nNDEzZjQyNTc1ZjdmMjZmYWQzMzE3YTc3ODc3MTIxMmZkYjgwMjQ1ODUwOTgxZTQ4\nYjU4YTRmMjVlMzQ0ZThmOTAxMzk0NzJlZmY2ODg2NzcxYTk4MmYzMDgzZGE1ZDQy\nMWYyNGMyOTE4MWU2Mzg4ODIyOGRjODFjYTYwZDY5ZTE=\n-----END PRIVATE KEY for erd1qyu5wthldzr8wx5c9ucg8kjagg0jfs53s8nr3zpz3hypefsdd8ssycr6th-----",
  keystoreKey: "{\"version\":4,\"kind\":\"secretKey\",\"id\":\"8ddff195-7ff9-414c-b7b9-902ea15c41ba\",\"address\":\"0139472eff6886771a982f3083da5d421f24c29181e63888228dc81ca60d69e1\",\"bech32\":\"erd1qyu5wthldzr8wx5c9ucg8kjagg0jfs53s8nr3zpz3hypefsdd8ssycr6th\",\"crypto\":{\"ciphertext\":\"24106185e72ad59e03b25caf165d44fc4e748b61c4a4196b2c2c616f61605b1509789cf89d0cd5270d8257a3950a2ead715ec0653fa1a2ce004fa3e81ef046c3\",\"cipherparams\":{\"iv\":\"34b50f913209c917e9f3a92ac90e44df\"},\"cipher\":\"aes-128-ctr\",\"kdf\":\"scrypt\",\"kdfparams\":{\"dklen\":32,\"salt\":\"388f3f59fbaf6fb0e287bd4e07ed2a0fe4845543e4b4931e6f092e0ec37f533e\",\"n\":4096,\"r\":8,\"p\":1},\"mac\":\"85426ae38d08a791075d8f31653c9207c5f210e984b392d01c5efbc55c947f5e\"}}",
  keystoreWords: "{\"version\":4,\"id\":\"f12e6ac1-dbb7-4f78-8658-7d233e30bddb\",\"kind\":\"mnemonic\",\"crypto\":{\"ciphertext\":\"2e45f695aaabb6324c9edb9b62b047aa78a51610fb3807e5e075e51d34bdb265f0c0cb6edf1df5e39be19ff03d269cda00cc6112d7089b30cf8b811176dfa825495e35996cf447e20c34f978d839782508fcac6acc45ef6a09d2669ac69ed1209588fa5c30c8e63a537fe83f340e2813ab56b86312b5f7e1f1f2f2b84c793dbd488147a55032cc483699aa4af1008bdf61b95d317681f8\",\"cipherparams\":{\"iv\":\"95b46ae33845d3ca92b7f1021f3118c0\"},\"cipher\":\"aes-128-ctr\",\"kdf\":\"scrypt\",\"kdfparams\":{\"dklen\":32,\"salt\":\"88082f7039110a528d879c506c48d16628f02f6519060c58033498b1ecc15758\",\"n\":4096,\"r\":8,\"p\":1},\"mac\":\"c478a9fb5a6d613054a4d241593a4621a489a20696711febc97517e0e78f4547\"}}"
} as const

test('SDK-1 package.json pins sdk-core 16.1.0; the lockfile has its integrity, no install script, no uuid', () => {
  const pkg = JSON.parse(read('package.json')) as { dependencies: Record<string, string> }
  assert.equal(pkg.dependencies['@multiversx/sdk-core'], '16.1.0', 'pinned to 16.1.0')
  const lock = JSON.parse(read('package-lock.json')) as { packages: Record<string, Record<string, unknown>> }
  const core = lock.packages['node_modules/@multiversx/sdk-core']!
  assert.equal(core.version, '16.1.0')
  assert.equal(core.integrity, SDK_CORE_1610, 'the registry\'s integrity')
  assert.equal(core.resolved, 'https://registry.npmjs.org/@multiversx/sdk-core/-/sdk-core-16.1.0.tgz')
  assert.equal(core.hasInstallScript, undefined, 'no install script')
  const gone = Object.keys(lock.packages).filter(p => /(^|\/)node_modules\/(uuid|@multiversx\/sdk-transaction-decoder)$/.test(p))
  assert.deepEqual(gone, [], 'uuid and sdk-transaction-decoder are out of the tree')
  assert.equal((JSON.parse(read('node_modules/@multiversx/sdk-core/package.json')) as { version: string }).version, '16.1.0', 'npm ci installed it')
})

function specs(): tx.TxSpec[] {
  return [
    tx.shopPayTx(1234n * E18),
    tx.joinTournamentTx(4122, 25n * E18),
    tx.claimRefundTx(4122),
    tx.registerAndPayTx(10n * E18, bob.address, 20_000_000),
    tx.registerAndPayTx(10n * E18, undefined, undefined),
    tx.swapEgldTx(1000n * E18, E18 / 10n),
    tx.swapWegldTx(1000n * E18, E18 / 10n),
    tx.fusionTx(alice.address, 5n * E18, [11, 12, 13], 1),
    tx.fusionWaiverTx(alice.address, 11, 3n * E18, 'payFusionCooldownWaiver'),
    // The gas limit the golden values were computed with on 15.4.0; the agent lists with 19M since ROY-2 (2026-12-22).
    { ...tx.auctionListTx(alice.address, 11, 500), gasLimit: 17_200_000n },
    tx.auctionBidTx(11, 600),
    tx.auctionCancelTx(11),
  ]
}

test('SDK-1 transactions (control) twelve kinds the agent builds sign to the same bytes as on 15.4.0', () => {
  const all = specs()
  assert.equal(all.length, GOLDEN.txs.length)
  all.forEach((spec, i) => {
    const want = GOLDEN.txs[i]!
    assert.equal(spec.label, want.label)
    const t = tx.buildTransaction(spec, alice.address, 42)
    assert.equal(sha(JSON.stringify(tx.toPlain(t))), want.unsigned, `${want.label}: the unsigned gateway JSON (simulation)`)
    alice.signTransaction(t)
    const plain = tx.toPlain(t)
    assert.equal(sha(computer.computeBytesForSigning(t)), want.bytes, `${want.label}: the bytes to sign`)
    assert.equal(Buffer.from(t.signature).toString('hex'), want.signature, `${want.label}: the signature`)
    assert.equal(computer.computeTransactionHash(t), want.hash, `${want.label}: the hash`)
    assert.equal(sha(JSON.stringify(plain)), want.plain, `${want.label}: the gateway JSON`)
    assert.equal(sha(JSON.stringify(t.toPlainObject())), want.plainObject, `${want.label}: the SDK's plain object (what the relay gets)`)
    assert.equal(computer.computeTransactionHash(Transaction.newFromPlainObject(plain)), want.roundTrip, `${want.label}: the hash read back from the gateway JSON`)
  })
})

test('SDK-1 message (control) the sign-in message signature is the same as on 15.4.0', () => {
  assert.equal(alice.signMessage('FoxLeague sign-in test 2026-12-07'), GOLDEN.message)
})

test('SDK-1 keys (control) derived addresses, the address of a public key and the shards are the same', () => {
  assert.deepEqual([0, 1, 2, 999].map(i => deriveWallet(WORDS, i).address), GOLDEN.addresses)
  assert.equal(new Address(Buffer.from(alice.pubkeyHex, 'hex')).toBech32(), GOLDEN.pubkeyAddress)
  assert.deepEqual([alice.address, bob.address, MAINNET.tournamentsContract].map(shardOf), GOLDEN.shards)
})

test('SDK-1 files (control) a PEM and keystores written by 15.4.0 load as before; 16.1.0 writes the same key file', () => {
  const dir = mkdtempSync(join(tmpdir(), 'sdk1-'))
  try {
    mkdirSync(join(dir, 'keys'), { recursive: true, mode: 0o700 })
    writeFileSync(join(dir, 'keys', `${alice.address}.pem`), `${GOLDEN.pem}\n`, { mode: 0o600 })
    assert.equal(loadImportedWallet(dir, alice.address, 7).address, alice.address, 'the agent\'s own key file loads at start')
    rmSync(join(dir, 'keys'), { recursive: true, force: true })
    const written = saveImportedKey(dir, Mnemonic.fromString(WORDS).deriveKey(0))
    assert.equal(readFileSync(join(dir, 'keys', `${written}.pem`), 'utf8'), `${GOLDEN.pem}\n`, 'the key file written now is the one 15.4.0 wrote, byte for byte')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
  const addressOf = (sk: ReturnType<typeof secretKeyFrom>): string => sk.generatePublicKey().toAddress('erd').toBech32()
  assert.equal(addressOf(secretKeyFrom({ kind: 'pem', pem: GOLDEN.pem })), alice.address, 'an imported PEM')
  assert.equal(addressOf(secretKeyFrom({ kind: 'keystore', keystore: GOLDEN.keystoreKey, password: 'golden-password' })), alice.address, 'a keystore that holds a key')
  assert.equal(addressOf(secretKeyFrom({ kind: 'keystore', keystore: GOLDEN.keystoreWords, password: 'golden-password', account: 1 })), bob.address, 'a keystore that holds recovery words, account 1')
})
