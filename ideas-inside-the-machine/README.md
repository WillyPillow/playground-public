# Ideas inside the machine

Two web pages that open up real AI models to show that they hold ideas, work in steps, and build what they make from those ideas instead of copying it. Written for people with no technical background.

| Folder | What it is |
| --- | --- |
| `full/` | The full interactive version. Six sections of exhibits you can operate: look words up in a word model, draw for a doodle recogniser, watch GPT-2 work an answer out, flip a disc inside Othello-GPT, replay Stable Diffusion step by step, and more. |
| `tour/` | The short tour. A 29-slide film of about eight and a half minutes, cut from the full version, in which a field of dots re-forms into each piece of evidence. It plays by itself or by scroll, swipe and arrow keys. |
| `build/` | The scripts that trained the small models, recorded the experiments and assembled the full page. |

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
  - `train_gen*.py`, `gen*.py`, `build_tok*.py`, `build_canon.py`, `stroke_check.py`, `tidy_*.py`, `samp_sheet*.py`, `blend_peek.py`: the drawing generator and the checks on what it draws.
  - `nn*.py`, `export_copy.py`: the copying machine that the drawing models are compared with, and GPT-2's recorded recitations.
  - `train_names.py`, `dup_names.py`, `twin_names.py`, `leave_names.py` and their `*_stats.py` and `export_*.py` partners: the names model and the memorisation, twin and leave-some-out experiments.
- **The tour's data.** `tour_export.js` records `tour/data.js` from the full page running locally.

The scripts are a record of what was run, not a one-command pipeline. They carry the absolute paths of the machine they ran on, and they expect a `build/data` folder that is not included here: about 5 GB of downloaded model weights (Stable Diffusion v1.4, Othello-GPT), datasets (GloVe, Quick, Draw!, the makemore names list, Project Gutenberg texts) and intermediate checkpoints. GPT-2 Large is fetched by the `transformers` library when its scripts run.

## Sources and third-party material

Each page lists its own sources: the full version under "How this page was made" at its foot, the tour under each slide.

Material from other people keeps its own terms, whatever licence the rest of this repository carries:

- `full/sd/il_0.webp`, `il_1.webp` and `il_2.webp` are cropped from Figure 7 of Burgert, Li, Leite, Ranasinghe and Ryoo, [Diffusion Illusions: Hiding Images in Plain Sight](https://arxiv.org/abs/2312.03817), 2023, used under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
- The data files are derived from the [GloVe](https://nlp.stanford.edu/projects/glove/) word vectors, the [Quick, Draw! dataset](https://github.com/googlecreativelab/quickdraw-dataset) (CC BY 4.0), the first-names list from [makemore](https://github.com/karpathy/makemore), [Project Gutenberg](https://www.gutenberg.org/) texts, and recordings of [GPT-2 Large](https://huggingface.co/openai-community/gpt2-large), [Othello-GPT](https://huggingface.co/NeelNanda/Othello-GPT-Transformer-Lens) and [Stable Diffusion v1.4](https://huggingface.co/CompVis/stable-diffusion-v1-4).
- The pages quote short passages from the papers and articles they cite.
