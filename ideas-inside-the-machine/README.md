# Ideas inside the machine

Two web pages that open up real AI models to show that they hold ideas, work in steps, and build what they make from those ideas instead of copying it. Written for people with no technical background.

| Folder | What it is |
| --- | --- |
| `full/` | The full interactive version. Six sections of exhibits you can operate: look words up in a word model, draw for a doodle recogniser, watch GPT-2 work an answer out, flip a disc inside Othello-GPT, replay Stable Diffusion step by step, and more. |
| `tour/` | The short tour. A 29-slide film of about eight and a half minutes, cut from the full version, in which a field of dots re-forms into each piece of evidence. It plays by itself or by scroll, swipe and arrow keys. |
| `build/` | The scripts that trained the small models, recorded the experiments and assembled the full page, with a script that downloads what they need. |

## Viewing

Both pages are static files. The full version loads its data with `fetch`, so it needs to be served over HTTP. From this folder:

```bash
python3 -m http.server 8000
```

Then open `http://localhost:8000/full/` or `http://localhost:8000/tour/`.

Both pages load their fonts from Google Fonts. The "Full version" links inside the tour point to the page's original private address; the same page is in `full/`.

## What is in `build/`

- **Page sources.** `index.base.html`, `app.base.js`, `sec4d.*`, `sec5.*` and `sec5f.js` are the parts of the full page. `splice.py` assembles them into `full/index.html` and `full/app.js`, and applies the wording in `voice.py`.
- **Experiments**, by file name:
  - `build_words.py`: the GloVe word vectors, cut down for the page.
  - `train_vision.py`, `export_vision*.py`, `build_qd.py`, `raster.py`: the doodle recogniser.
  - `lens*.py`, `build_lens.py`, `patch_explore.py`, `cap_explore.py`, `recite.py`: recordings from GPT-2 Large.
  - `oth*.py`: reading the board out of Othello-GPT and flipping discs in it.
  - `sd*.py`: recordings from Stable Diffusion v1.4, and the crop of the Diffusion Illusions figure.
  - `train_gen*.py`, `gen*.py`, `build_tok*.py`, `build_canon.py`, `stroke_check.py`, `export_draw.py`, `tidy_*.py`, `samp_sheet*.py`, `blend_peek.py`: the drawing generator and the checks on what it draws.
  - `nn*.py`, `export_copy.py`: the copying machine that the drawing models are compared with, and GPT-2's recorded recitations.
  - `train_names.py`, `dup_names.py`, `twin_names.py`, `leave_names.py` and their `*_stats.py` and `export_*.py` partners: the names model and the memorisation, twin and leave-some-out experiments.
- **The tour's data.** `tour_export.js` made the first recording of `tour/data.js` from the full page running locally. It can no longer rebuild that file: see the note below.
- **Set-up.** `fetch_data.py` downloads the models and datasets the scripts read. `requirements.txt` lists the package versions they ran with.

## Re-running the experiments

Everything the two pages load is already in `full/` and `tour/`. This section is for running the experiments again.

### 1. Set up

The scripts ran on Python 3.13, on CPU only, with the package versions in `build/requirements.txt`.

```bash
cd build
```

```bash
pip install torch==2.16.0 --index-url https://download.pytorch.org/whl/cpu
```

```bash
pip install -r requirements.txt
```

### 2. Download the models and datasets

```bash
python3 fetch_data.py
```

This puts about 3.2 GB in `build/data/`, which git ignores. Each file is checked against the SHA-256 of the copy the original run used, and files that are already there are skipped, so the script can be run again after an interruption. To fetch only some groups, name them: `python3 fetch_data.py names othello`.

| Group | Size | What | From |
| --- | --- | --- | --- |
| `words` | 394 MB | GloVe vectors, Wikipedia + Gigaword, 300 numbers a word | the [gensim-data](https://github.com/RaRe-Technologies/gensim-data) release |
| `drawings` | 608 MB | The first 38 MB of each of 16 Quick, Draw! files, which holds the 26,000 drawings per word the scripts use | Google Cloud Storage |
| `names` | under 1 MB | 32,033 first names | the makemore repository |
| `texts` | 8 MB | Six books | Project Gutenberg |
| `othello` | 101 MB | Othello-GPT weights | Hugging Face |
| `sd` | 2.1 GB | Stable Diffusion v1.4 weights, half precision | Hugging Face |
| `illusions` | 2 MB | Figure 7 of the Diffusion Illusions paper | arXiv |
| `gpt2` | 3.25 GB | GPT-2 Large. Optional and not in the default set: the scripts that use it fetch it on first use. | Hugging Face |

After downloading the `words` group the script also cuts the vectors down to the 120,000 most frequent words (`data/glove120k.pkl`), which is the file `build_words.py` reads.

### 3. Run the scripts

Run every script from inside `build/`, as `python3 name.py`. They read from `data/` and write the page's files straight into `../full/`.

| Writes | Needs group | Run, in this order |
| --- | --- | --- |
| `full/words.json` | `words` | `build_words.py` |
| `full/vision.json` | `drawings` | `build_qd.py`, `train_vision.py`, `export_vision.py`, `export_vision2.py` |
| `full/lens.json` | `gpt2` | `build_lens.py` |
| `full/othello.json` | `othello` | `oth_probe.py`, `oth_final.py`, `oth_export.py` |
| `full/copy.json` | `drawings`, `texts`, `gpt2` | `recite.py`, `export_copy.py` |
| `full/sd.json`, `full/sd/` | `sd`, `illusions` | `sd_record.py`, `sd_extra.py`, `sd_export.py`, `sd_edit.py 0 plain`, `sd_edit_export.py`, `sd_illusion_export.py` |
| `full/draw.json` | `drawings` | after the `vision.json` row: `build_tok.py`, `train_gen.py 45`, `build_tok2.py`, `train_gen2.py` (see below), `build_canon.py`, `nn_eval.py`, `gen_export2.py 0.7 4 data/gen2.pt full`, `stroke_check.py`, `export_draw.py` |
| `full/names.json` | `names` | `train_names.py`, `dup_names.py`, `export_names.py` |
| `full/twins.json` | `names` | after `train_names.py`: `twin_names.py 30 100 300 1000 3000 13247`, `twin_stats.py` |
| `full/leave.json` | `names` | after `train_names.py`: `leave_names.py s0 s1 s2 s3 s4 k10 k100 k1000 k10000 swap w1 w2 w3 w4 shuf`, `leave_stats.py` |
| `full/index.html`, `full/app.js` | none | `splice.py` |

The scripts not named above were used to choose examples and settings or to check a result. `oth_hood.py` measures the numbers quoted in the text of exhibit 4D.

### What to expect

- **Training gives a slightly different drawing model.** `train_gen.py` and `train_gen2.py` stop after a set number of minutes, so a different machine gets a different number of steps. The drawing model on the page was trained in two stages: `train_gen2.py 62 2e-3 data/gen2.pt`, stopped by hand at about step 4,300 and copied to `data/gen2_stage1.pt`, then `train_gen2.py 36 1.3e-3 data/gen2.pt data/qd_tok2.npz data/gen2_stage1.pt`. `export_draw.py` attaches a verdict sentence written for that model and refuses to run on a model with different counts.
- **The numbers in the page's text were typed in.** The scripts write the data files the exhibits load. Figures quoted in the prose of `index.base.html`, `sec*.html` and `voice.py` were copied from script output by hand.
- **`tour/data.js` cannot be rebuilt from here.** `tour_export.js` wrote its first version. As the tour was reworked, five parts it no longer shows were removed from the file and two were added, in one-off steps that were not saved as scripts. The script now writes to `data/tour_data.js` instead, so that running it cannot replace the tour's file with the older layout. To run it, serve `full/` on port 8765 first; it needs Node and Playwright.
- **What was checked.** `fetch_data.py` was run from scratch into an empty folder, and every file matched the copy the original run used. One book had new Project Gutenberg notices around the same text. The `gpt2` group was only run with GPT-2 Large already in the Hugging Face cache. Re-run on those fresh downloads, `build_words.py`, `build_qd.py`, `build_tok.py`, `train_names.py`, `recite.py`, `oth_final.py` and `oth_hood.py` wrote files identical, byte for byte, to the original run's (the two Othello scripts used the original run's probes). Stable Diffusion, loaded from the fresh download by `sd_peek.py`, decoded a recorded run to the same picture as before. With the original run's trained models and recordings placed in `data/`, every script that writes into `full/` wrote a file identical to the committed one. The long training and recording steps were not run again from this folder: `train_vision.py`, `train_gen.py`, `train_gen2.py`, `oth_probe.py`, `sd_record.py`, `sd_extra.py`, `sd_edit.py`, `build_canon.py`, `nn_eval.py`, `gen_export2.py`, `stroke_check.py`, `dup_names.py`, `twin_names.py` and `leave_names.py`, and also `export_vision.py` and `build_tok2.py`.

## Sources and third-party material

Each page lists its own sources: the full version under "How this page was made" at its foot, the tour under each slide.

Material from other people keeps its own terms, whatever licence the rest of this repository carries:

- `full/sd/il_0.webp`, `il_1.webp` and `il_2.webp` are cropped from Figure 7 of Burgert, Li, Leite, Ranasinghe and Ryoo, [Diffusion Illusions: Hiding Images in Plain Sight](https://arxiv.org/abs/2312.03817), 2023, used under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
- The data files are derived from the [GloVe](https://nlp.stanford.edu/projects/glove/) word vectors, the [Quick, Draw! dataset](https://github.com/googlecreativelab/quickdraw-dataset) (CC BY 4.0), the first-names list from [makemore](https://github.com/karpathy/makemore), [Project Gutenberg](https://www.gutenberg.org/) texts, and recordings of [GPT-2 Large](https://huggingface.co/openai-community/gpt2-large), [Othello-GPT](https://huggingface.co/NeelNanda/Othello-GPT-Transformer-Lens) and [Stable Diffusion v1.4](https://huggingface.co/CompVis/stable-diffusion-v1-4).
- The pages quote short passages from the papers and articles they cite.
