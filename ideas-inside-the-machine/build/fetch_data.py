#!/usr/bin/env python3
"""Download what the scripts in this folder read, into build/data/.

    python3 fetch_data.py                  every group except gpt2
    python3 fetch_data.py names othello    only the groups named
    python3 fetch_data.py --list           the groups, their sizes and what they are for

Each file is checked against the SHA-256 of the copy the original run used. A file that is already here and
matches is left alone, so the script can be run again after an interruption. Project Gutenberg revises the notices
around its books now and then, so a book is checked by its text between the start and end markers, which is the
part recite.py reads.

Only the standard library is needed, except that the words group needs numpy and the sd and gpt2 groups need
huggingface_hub.
"""
import hashlib, http.client, os, subprocess, sys, time, urllib.error, urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
DATA = os.path.join(HERE, 'data')
DRAWINGS = 'cat fish bird butterfly tree flower sun cloud star house car bicycle apple umbrella face clock'.split()
BOOKS = {'pride': 1342, 'twocities': 98, 'mobydick': 2701, 'hamlet': 1524, 'kjv': 10, 'alice': 11}
QD_BYTES = 38_000_000      # the scripts use the first 26,000 recognised drawings of each word; this much of each file holds them

# SHA-256, size in bytes and path under data/ of every file the original run downloaded.
ORIGINAL = """
0a7aebbe49097dc6e5ffff7a25e9aa20181a6e862050ca68bd2f36e056739e00   394362229  glove300.gz
0a30b5557f192f32ab962680889aac5f6fda0f4cecf40a6d0b5694f58ea8cc4d      228145  names/names.txt
aef97afb1e7ec9dbef1d9007174458830a5c428d62f1e2338128879b179bd5c4   101252825  othello_dl/synthetic_model.pth
d881b4dd1c65e6c000987f777a9155c200ddcc541a78064cecccb2976e3a631c     1795382  di/rearrangeFlipIllusion.png
af51511c105c2a4af4150afc02ef4578235714d9e6fc5f3484d17410a1feed0f    38000000  qd/apple.ndjson
a50f24e18c6fd3d6835769bac7e9bbcf0e45d32642ea317c50eb864003d02b13    38000000  qd/bicycle.ndjson
dbe3bd90e4cda999c2c103d98e5f0b1e28a397c06b4a5dc37685cf7e415fef54    38000000  qd/bird.ndjson
697ce3e8133be772f939291a80cf70a0a4c3df0c2055d0ca14c8f075705bf549    38000000  qd/butterfly.ndjson
dc5244328691409eedb2ac6af44fd8fa3c5b9807ad96a2d980b1d96468e84f3d    38000000  qd/car.ndjson
c355a309a3843ef7e55c6f6ed78fd27e6eef98b40c14323a6ac9bc1221cab168    38000000  qd/cat.ndjson
cb068428bc85bb5dcc37d4d46558ea1f3075bfb92c6f6dde7807cb58a730438b    38000000  qd/clock.ndjson
bd5bc6294e8fccb2e12f1e1184b2033835e7c39080a2e2e10b5da3a8f81edb77    38000000  qd/cloud.ndjson
1fa3899f9c2f6329d374377c24cdae3fb4d77336023400d9e56c460b9a5ffa74    38000000  qd/face.ndjson
5c926e3dfd2ff480ff4adb6759d4cdee7831a2d718e95a086ba7bba09e022392    38000000  qd/fish.ndjson
c155339b19962149dd74127b9b016fd998689bfe62ab33b43d73e5dd00200941    38000000  qd/flower.ndjson
16afd3ed4f4b994a723bc091893e82dff3f1963e50ffbcdfeda11dc7c8e41747    38000000  qd/house.ndjson
d27f9de164b250b408081c84d3edaa97054b403ac61700b5905a4ba02e3703b8    38000000  qd/star.ndjson
6f70e6221a42624fae7c84f1de99590c37a702f1ab9c3032dd2063094a697a54    38000000  qd/sun.ndjson
2cbe413e8dbd434b5e3be3952fccff86570e0df3ec301ffb7d490b647f412f48    38000000  qd/tree.ndjson
c6468b3f3abb8fbdfd411c9b1ee9faf3e0e27405e3e5ac69bbada1ff7527d8be    38000000  qd/umbrella.ndjson
c7cc314014486aa2f7f17ab8f90197fe0412c818cdefb9e15601ae58752b5001         541  sd14_dl/model_index.json
8ef0570934f3a3885ec5b71f2a485619026c70dae620ded09d8419bcbf98a9e5         209  sd14_dl/scheduler/.ipynb_checkpoints/scheduler_config-checkpoint.json
8335df29b53da12e9aeca35b1c2e60d88b23eae4cc5ad3d07efdcd7f003cc343         313  sd14_dl/scheduler/scheduler_config.json
aa210e6d6abd239a466af57a1dadb62d5ced63295064d295a549e08a6c4a2020         592  sd14_dl/text_encoder/config.json
77795e2023adcf39bc29a884661950380bd093cf0750a966d473d1718dc9ef4e   246144864  sd14_dl/text_encoder/model.fp16.safetensors
9fd691f7c8039210e0fced15865466c65820d09b63988b0174bfe25de299051a      524619  sd14_dl/tokenizer/merges.txt
c4864a9376a8401918425bed71fc14fc0e81f9b59ec45c1cf96cccb2df508eac         472  sd14_dl/tokenizer/special_tokens_map.json
00439066fcba73de57644cf41e4e3b9f2dbb09d7f3fc2005898ba52399045882         806  sd14_dl/tokenizer/tokenizer_config.json
e089ad92ba36837a0d31433e555c8f45fe601ab5c221d4f607ded32d9f7a4349     1059962  sd14_dl/tokenizer/vocab.json
d6749baad843798f21da6c2d3dd9d642e5ebb73455ade4763158f5c6d3e95b03         743  sd14_dl/unet/config.json
a35404d03ec8f977715a4d2a080ddf72e2144f2ee49bb1ee213258bc64f9cc87  1719125304  sd14_dl/unet/diffusion_pytorch_model.fp16.safetensors
0e5966d4d52c8077648754ffd2c14ab5e0b26a4bdfa6af1d207c27550fa6d2af         551  sd14_dl/vae/config.json
4fbcf0ebe55a0984f5a5e00d8c4521d52359af7229bb4d81890039d2aa16dd7c   167335342  sd14_dl/vae/diffusion_pytorch_model.fp16.safetensors
"""
ORIGINAL = {p: (h, int(n)) for h, n, p in (line.split() for line in ORIGINAL.strip().splitlines())}
# SHA-256 of each book between Project Gutenberg's start and end markers, read the way recite.py reads it.
BOOK_TEXT = {
    'pride': 'e79303d04de9260489f9d5a2ad4aae5776680fcec484f2e732d6ded7411bf402',
    'twocities': 'eb2da2c905cdc30f2265e0473e3abf8533cf46432923f31a5309cf108d5650a0',
    'mobydick': '9b3ebac584a420f54ddcc7fe0d7fe2e37bc69f2b0e2e0aac32f86a0a3f8d47cd',
    'hamlet': '29e746e57741a3f6bfa47c2b595bb09a37af3c26f1a238e10ee62fefd2f261a2',
    'kjv': '492a650603e06e0dd32c2b9253ce13b7cd6e49c9420c92f9ee290582b4b2a1b4',
    'alice': 'e3917589f48b4e9f4b731a6b7e127cf9ddd6e1b3819c78be02a2702ee73bfdb1',
}
ABOUT = {'texts': 'about 8 MB', 'gpt2': 'about 3,250 MB'}

GROUPS = {
    'words': 'GloVe word vectors (Wikipedia + Gigaword, 300 numbers a word), for build_words.py',
    'drawings': 'Quick, Draw! pen strokes for 16 words, for build_qd.py, build_tok.py and build_canon.py',
    'names': 'the makemore list of first names, for train_names.py',
    'texts': 'six Project Gutenberg books, for recite.py',
    'othello': 'Othello-GPT weights, for the oth_*.py scripts',
    'sd': 'Stable Diffusion v1.4 weights in half precision, for the sd_*.py scripts',
    'illusions': 'one figure of the Diffusion Illusions paper, for sd_illusion_export.py',
    'gpt2': 'GPT-2 Large, into the Hugging Face cache (optional: its scripts fetch it on first use anyway)',
}
URLS = {'glove300.gz': 'https://github.com/RaRe-Technologies/gensim-data/releases/download/glove-wiki-gigaword-300/glove-wiki-gigaword-300.gz',
        'names/names.txt': 'https://raw.githubusercontent.com/karpathy/makemore/master/names.txt',
        'othello_dl/synthetic_model.pth': 'https://huggingface.co/NeelNanda/Othello-GPT-Transformer-Lens/resolve/main/synthetic_model.pth',
        'di/rearrangeFlipIllusion.png': 'https://arxiv.org/html/2312.03817v1/rearrangeFlipIllusion.png'}
URLS.update({f'qd/{c}.ndjson': f'https://storage.googleapis.com/quickdraw_dataset/full/simplified/{c}.ndjson' for c in DRAWINGS})
URLS.update({f'texts/{name}.txt': f'https://www.gutenberg.org/cache/epub/{n}/pg{n}.txt' for name, n in BOOKS.items()})
FILES = {'words': ['glove300.gz'], 'drawings': [f'qd/{c}.ndjson' for c in DRAWINGS], 'names': ['names/names.txt'],
         'texts': [f'texts/{name}.txt' for name in BOOKS], 'othello': ['othello_dl/synthetic_model.pth'],
         'sd': sorted(p for p in ORIGINAL if p.startswith('sd14_dl/')), 'illusions': ['di/rearrangeFlipIllusion.png']}
GPT2 = ('openai-community/gpt2-large', ['config.json', 'model.safetensors', 'vocab.json', 'merges.txt', 'tokenizer.json',
                                        'tokenizer_config.json', 'generation_config.json'])
problems = []


def sha256(path):
    h = hashlib.sha256()
    with open(path, 'rb') as f:
        for chunk in iter(lambda: f.read(1 << 20), b''):
            h.update(chunk)
    return h.hexdigest()


def book_text(path):
    t = open(path, encoding='utf-8-sig').read().replace('\r\n', '\n')
    a = t.find('*** START OF'); a = t.find('\n', a) + 1; b = t.find('*** END OF')
    return hashlib.sha256(t[a:b].encode('utf-8')).hexdigest()


def matches(rel):
    path = os.path.join(DATA, rel)
    if not os.path.exists(path):
        return False
    if rel.startswith('texts/'):
        return book_text(path) == BOOK_TEXT[os.path.basename(rel)[:-4]]
    return os.path.getsize(path) == ORIGINAL[rel][1] and sha256(path) == ORIGINAL[rel][0]


def download(url, dest, limit=None):
    """Fetch url into dest. With limit, only the first `limit` bytes."""
    headers = {'User-Agent': 'fetch_data.py'}
    if limit:
        headers['Range'] = f'bytes=0-{limit - 1}'
    part = dest + '.part'
    for attempt in range(4):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=headers), timeout=60) as r, open(part, 'wb') as f:
                total = limit or int(r.headers.get('Content-Length') or 0)
                done, shown = 0, 0
                while limit is None or done < limit:
                    chunk = r.read(1 << 20 if limit is None else min(1 << 20, limit - done))
                    if not chunk:
                        break
                    f.write(chunk)
                    done += len(chunk)
                    if total > 20e6 and done * 10 // total > shown:
                        shown = done * 10 // total
                        print(f'    {shown * 10:3d}%  {done / 1e6:,.0f} MB', flush=True)
            os.replace(part, dest)
            return
        except (urllib.error.URLError, http.client.HTTPException, OSError) as e:
            print(f'    attempt {attempt + 1} failed: {e}', flush=True)
            time.sleep(2 ** (attempt + 1))
    raise SystemExit(f'could not download {url}')


def get(rel, group):
    dest = os.path.join(DATA, rel)
    os.makedirs(os.path.dirname(dest), exist_ok=True)
    if matches(rel):
        print(f'  ok        {rel}')
        return
    print(f'  fetching  {rel}' + (f'  ({ORIGINAL[rel][1] / 1e6:,.1f} MB)' if rel in ORIGINAL else ''), flush=True)
    download(URLS[rel], dest, QD_BYTES if group == 'drawings' else None)
    check(rel)


def check(rel):
    if matches(rel):
        return
    problems.append(rel)
    print(f'  MISMATCH  {rel} is not the file the original run used')


def prepare_words():
    """glove300.gz -> glove120k.pkl: the 120,000 most frequent words, which is what build_words.py reads."""
    out = os.path.join(DATA, 'glove120k.pkl')
    if os.path.exists(out):
        print('  ok        glove120k.pkl')
        return
    import gzip, pickle
    import numpy as np
    print('  building  glove120k.pkl', flush=True)
    words, vecs = [], []
    with gzip.open(os.path.join(DATA, 'glove300.gz'), 'rt', encoding='utf8') as f:
        first = f.readline().split()
        if len(first) != 2:               # no "count dimensions" header line: the first line is already a word
            words.append(first[0]); vecs.append(np.array(first[1:], dtype=np.float32))
        for i, line in enumerate(f):
            if i >= 120000:
                break
            p = line.rstrip().split(' ')
            if len(p) != 301:
                continue
            words.append(p[0]); vecs.append(np.asarray(p[1:], dtype=np.float32))
    with open(out + '.part', 'wb') as f:
        pickle.dump((words, np.vstack(vecs)), f)
    os.replace(out + '.part', out)
    print(f'            {len(words):,} words')


def fetch_sd():
    if all(matches(rel) for rel in FILES['sd']):
        for rel in FILES['sd']:
            print(f'  ok        {rel}')
        return
    print('  fetching  sd14_dl/  (2,134 MB, through sd_dl.py)', flush=True)
    subprocess.check_call([sys.executable, os.path.join(HERE, 'sd_dl.py'), os.path.join(DATA, 'sd14_dl')])
    for rel in FILES['sd']:
        check(rel)


def fetch_gpt2():
    from huggingface_hub import snapshot_download
    print('  fetching  ' + GPT2[0] + '  (about 3,250 MB)', flush=True)
    print('            saved to', snapshot_download(GPT2[0], allow_patterns=GPT2[1]))


def main(argv):
    if '--list' in argv or '-h' in argv or '--help' in argv:
        print(__doc__)
        for g, what in GROUPS.items():
            size = ABOUT.get(g) or f'{max(1, round(sum(ORIGINAL[rel][1] for rel in FILES[g]) / 1e6)):,} MB'
            print(f'  {g:10s} {size:>14s}  {what}')
        return
    groups = argv or [g for g in GROUPS if g != 'gpt2']
    unknown = [g for g in groups if g not in GROUPS]
    if unknown:
        raise SystemExit(f'unknown group: {" ".join(unknown)}   (groups: {" ".join(GROUPS)})')
    for d in ('sd_out', 'twins', 'leave'):       # folders the recording and training scripts write into
        os.makedirs(os.path.join(DATA, d), exist_ok=True)
    for g in groups:
        print(f'{g}: {GROUPS[g]}')
        if g == 'sd':
            fetch_sd()
        elif g == 'gpt2':
            fetch_gpt2()
        else:
            for rel in FILES[g]:
                get(rel, g)
            if g == 'words':
                prepare_words()
    if problems:
        raise SystemExit(f'{len(problems)} file(s) differ from the original run: ' + ', '.join(problems))
    print('done')


if __name__ == '__main__':
    main(sys.argv[1:])
