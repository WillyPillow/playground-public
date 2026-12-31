# Download the Stable Diffusion v1.4 weights (half-precision safetensors; no pickles, no safety-checker file).
import sys
from huggingface_hub import snapshot_download, list_repo_files
repo='CompVis/stable-diffusion-v1-4'
fs=list_repo_files(repo); print([f for f in fs if 'safetensors' in f or f.endswith('.json') or 'tokenizer' in f])
p=snapshot_download(repo,local_dir=sys.argv[1],allow_patterns=['model_index.json','scheduler/*','tokenizer/*','text_encoder/config.json','text_encoder/model.fp16.safetensors',
    'unet/config.json','unet/diffusion_pytorch_model.fp16.safetensors','vae/config.json','vae/diffusion_pytorch_model.fp16.safetensors'])
print('saved to',p)
