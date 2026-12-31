# Load Stable Diffusion v1.4 for CPU and run it step by step, keeping every intermediate state.
import torch, numpy as np
from diffusers import StableDiffusionPipeline, DPMSolverMultistepScheduler
from PIL import Image
PATH='/home/user/ai-ideas-demo/build/data/sd14_dl'
def load(threads=4):
    torch.set_num_threads(threads)
    pipe=StableDiffusionPipeline.from_pretrained(PATH,variant='fp16',torch_dtype=torch.float32,safety_checker=None,feature_extractor=None,requires_safety_checker=False,use_safetensors=True)
    pipe.scheduler=DPMSolverMultistepScheduler.from_config(pipe.scheduler.config)
    pipe.set_progress_bar_config(disable=True)
    return pipe
@torch.no_grad()
def embed(pipe,text):
    ids=pipe.tokenizer(text,padding='max_length',max_length=pipe.tokenizer.model_max_length,truncation=True,return_tensors='pt').input_ids
    return pipe.text_encoder(ids)[0]
@torch.no_grad()
def decode(pipe,lat):
    img=pipe.vae.decode(lat/pipe.vae.config.scaling_factor).sample
    img=(img/2+0.5).clamp(0,1)[0].permute(1,2,0).numpy()
    return Image.fromarray((img*255).round().astype(np.uint8))
@torch.no_grad()
def run(pipe,cond,seed,steps=15,size=512,guidance=7.5,keep=None):
    """cond: text embedding [1,77,768]. Returns (list of (step index, canvas before that step, the model's guess at the clean picture
    made during that step) for the kept steps, final latent). Everything is in the compressed 4 x 64 x 64 space."""
    g=torch.Generator().manual_seed(seed); un=embed(pipe,'')
    lat=torch.randn((1,4,size//8,size//8),generator=g)
    pipe.scheduler.set_timesteps(steps); lat=lat*pipe.scheduler.init_noise_sigma; kept=[]
    for i,t in enumerate(pipe.scheduler.timesteps):
        before=lat.clone()
        inp=pipe.scheduler.scale_model_input(torch.cat([lat,lat]),t)
        eps=pipe.unet(inp,t,encoder_hidden_states=torch.cat([un,cond])).sample
        eu,ec=eps.chunk(2); eps=eu+guidance*(ec-eu)
        lat=pipe.scheduler.step(eps,t,lat).prev_sample
        if keep is None or i in keep: kept.append((i,before.half(),pipe.scheduler.model_outputs[-1].clone().half()))
    return kept,lat
