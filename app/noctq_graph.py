"""Build the two ComfyUI graphs. Node ids are fixed, because receipts and the UI read them.

Text: 1-3 loaders, 4 encode, 5 canvas, 6 sample, 7 decode, 8 fit, 9 save.
Edit: 1-3 loaders, 4/10 references, 5 encode, 6 sample, 7 decode, 8 save.
Refine: 1-3 loaders, 4 encode, 5 picture, 26 enlarge, 27 to latent, 6 sample, 7 decode, 9 save.
All: 20 APG and 21 FreSca when guidance shaping is on, 22 EasyCache when steps may be reused,
23 and 24 wrap the edges of a tile, 25 drops the alpha channel of a solid picture,
28 says where the worked-out references are kept, 29 and 30 are the few-step LoRA and its noise schedule.
An edit at cfg 1 encodes its words once: 31/32 the references at the size of the edit, 33/34 their latents,
35/36 hand those to the model, 37 is the canvas. 38 has the words without the references and 39 draws the first steps from them.
From the third reference on, each one has four numbers of its own from 101, see picture_nodes().
60 is the LoRA of a trained style. 61-65 make a person follow the figure of a pose.
"""
import re

from noctq_config import CONFIG

NEGATIVE = ('blurry subject, extra limbs, duplicate animal, malformed paws, oversharpening halos, '
            'oversaturation, text, watermark')


def to_avoid(negative, every=False):
    """What the person added to the excluded words, for the writer of the details. The usual ones are only about flaws of a picture.

    every: nothing stood there before the person wrote, as with an edit, so all of it counts."""
    usual = set() if every else {word.strip().casefold() for word in NEGATIVE.split(',')}
    words = [word.strip() for word in re.split('[,，、;；\n]', negative or '')]
    return '、'.join(dict.fromkeys(word for word in words if word and word.casefold() not in usual))


# APG keeps CFG 3 from oversaturating. FreSca strengthens fine detail. Both need cfg above 1.
SHAPING = {'eta': 1.0, 'norm_threshold': 10.0, 'momentum': 0.3, 'scale_low': 1.0, 'scale_high': 2.0, 'freq_cutoff': 8}

# The few-step LoRA learned this schedule. It has no use for guidance, so cfg stays 1 and the excluded words do nothing.
TURBO = {'steps': 8, 'cfg': 1.0, 'shaping': None, 'reuse': None}
TURBO_SHIFT = {'max_shift': .6935, 'base_shift': .5}
TURBO_SAMPLER = 'er_sde'
POSE_STRENGTH = .7  # At 1.0 the pose is no closer, and more of the clothes change.


def node(kind, **inputs):
    return {'class_type': kind, 'inputs': inputs}


def picture_nodes(n):
    """The ids of the nodes that load reference n, bring it to its size, encode it and hand it to the model. n counts from 1."""
    if n < 3:  # The same as in every picture that is there already.
        return ('4', '10')[n - 1], f'{30 + n}', f'{32 + n}', f'{34 + n}'
    return tuple(str(101 + 4 * (n - 3) + k) for k in range(4))


def _loaders():
    return {'1': node('UNETLoader', unet_name=CONFIG.unet, weight_dtype='default'),
            '2': node('CLIPLoader', clip_name=CONFIG.clip, type='qwen_image', device='default'),
            '3': node('VAELoader', vae_name=CONFIG.vae)}


def _words(prompt, negative, cfg, **references):
    """The encode node. At cfg 1 the sampler ignores the excluded words, and reading the pictures a second time for them took 4 s of every edit."""
    if cfg == 1:
        return node('TextEncodeMingImageEdit', clip=['2', 0], prompt=prompt, **references)
    return node('TextEncodeQwenImage21', clip=['2', 0], prompt=prompt, negative_prompt=negative, resolution=1024)


def _model(graph, shaping, reuse, tile=False, references=False, turbo=None):
    model = ['1', 0]
    if turbo:
        graph['29'] = node('LoraLoaderModelOnly', model=model, lora_name=CONFIG.turbo_lora, strength_model=1.0)
        graph['30'] = node('ModelSamplingFlux', model=['29', 0], **TURBO_SHIFT, width=turbo[0], height=turbo[1])
        model = ['30', 0]
    if references:
        # The model works out the references once and reads the result in every step: 8 GB for a 1920 x 1088 edit, half of that as int8.
        # Without this node ComfyUI 0.49 decides where to keep it. At 2752 x 1536 that spoils the picture without an error
        # (Comfy-Org/ComfyUI issue 18469), and with little free RAM it gives up and every step takes half as long again.
        graph['28'] = node('QwenImage21Cache', model=model, device='cpu', dtype='int8')
        model = ['28', 0]
    if tile:
        graph['23'] = node('SeamlessTiling', model=model, tile_x=True, tile_y=True)
        model = ['23', 0]
    if reuse:
        # Skip a step when the picture changed less than this since the last computed one. The first and last steps always run.
        graph['22'] = node('EasyCache', model=model, reuse_threshold=reuse, start_percent=.15, end_percent=.95, verbose=False)
        model = ['22', 0]
    if not shaping:
        return model
    graph['20'] = node('APG', model=model, **{k: shaping[k] for k in ('eta', 'norm_threshold', 'momentum')})
    graph['21'] = node('FreSca', model=['20', 0], **{k: shaping[k] for k in ('scale_low', 'scale_high', 'freq_cutoff')})
    return ['21', 0]


def _sampler(graph, *, positive, negative, latent, seed, steps, cfg, shaping, reuse, tile=False, denoise=1.0, references=False, turbo=None, sampler=None, schedule=None):
    return node('KSampler', model=_model(graph, shaping, reuse, tile, references, turbo), positive=positive, negative=negative, latent_image=latent,
                seed=seed, steps=steps, cfg=float(cfg), sampler_name=sampler or (TURBO_SAMPLER if turbo else 'euler'), scheduler=schedule or 'simple', denoise=denoise)


def _decoded(graph, *, tile=False, alpha=False):
    """The picture after node 7. The model always writes an alpha channel, near 251 in a solid picture, which other programs show as slightly see-through."""
    vae = ['3', 0]
    if tile:
        graph['24'] = node('SeamlessTilingVAE', vae=vae, tile_x=True, tile_y=True)
        vae = ['24', 0]
    # Decoding in tiles left a coloured line at each seam and took longer. ComfyUI falls back to tiles when memory runs out.
    graph['7'] = node('VAEDecode', samples=['6', 0], vae=vae)
    if alpha:
        return ['7', 0]
    graph['25'] = node('SplitImageWithAlpha', image=['7', 0])
    return ['25', 0]


def trained(graph, style):
    """Put the LoRA of a trained style onto the model, below everything else that changes it. Other styles leave the graph as it is."""
    if style and style.get('lora'):
        for part in graph.values():
            if part['inputs'].get('model') == ['1', 0]:
                part['inputs']['model'] = ['60', 0]
        graph['60'] = node('LoraLoaderModelOnly', model=['1', 0], lora_name=style['lora'], strength_model=float(style['strength']))
    return graph


def posed(graph, *, figure, base, mask):
    """Make the person in the masked part follow a figure from noctq_pose. The three are staged pictures of one size.

    Call it before trained(): the control works on the finished model, and a LoRA goes below everything."""
    graph['61'] = node('ModelPatchLoader', name=CONFIG.pose_control)
    graph['62'] = node('LoadImage', image=figure)
    graph['63'] = node('LoadImage', image=base)
    graph['64'] = node('LoadImageMask', image=mask, channel='red')
    graph['65'] = node('ZImageFunControlnet', model=graph['6']['inputs']['model'], model_patch=['61', 0], vae=['3', 0], image=['62', 0],
                       inpaint_image=['63', 0], mask=['64', 0], strength=POSE_STRENGTH, start_percent=0.0, end_percent=1.0)
    graph['6']['inputs']['model'] = ['65', 0]
    return graph


def text_graph(prompt, *, render, output, seed, steps, cfg, prefix, shaping=None, negative=NEGATIVE, reuse=None, tile=False, alpha=False, turbo=False,
               sampler=None, schedule=None):
    """output may equal render, crop it by a few rows, or be a different size of nearly the same shape. Then the longer side loses a little."""
    (width, height), (final_w, final_h) = render, output
    graph = _loaders()
    graph['4'] = _words(prompt, negative, cfg)
    graph['5'] = node('EmptyLatentImage', width=width, height=height, batch_size=1)
    graph['6'] = _sampler(graph, positive=['4', 0], negative=['4', int(cfg != 1)], latent=['5', 0], seed=seed, steps=steps,
                          cfg=cfg, shaping=shaping, reuse=reuse, tile=tile, turbo=render if turbo else None, sampler=sampler, schedule=schedule)
    picture = _decoded(graph, tile=tile, alpha=alpha)
    if render == output:
        pass
    elif width == final_w and height > final_h:
        graph['8'] = node('ImageCrop', image=picture, width=final_w, height=final_h, x=0, y=(height - final_h) // 2)
        picture = ['8', 0]
    else:
        graph['8'] = node('ImageScale', image=picture, upscale_method='lanczos', width=final_w, height=final_h, crop='disabled' if width * final_h == height * final_w else 'center')
        picture = ['8', 0]
    graph['9'] = node('SaveImage', images=picture, filename_prefix=prefix)
    return graph


def second_seed(seed):
    """Far from the seeds of the next pictures of a batch, which count up by one."""
    return (seed + 2**31) % 2**32


def _led(graph, words, steps):
    """The composition forms in the first steps. While the references take no part in them, they say how to draw and not what.

    Two samplers, because the cache of the references cannot change its words halfway. Together they run the same steps as one.
    er_sde adds noise in every step, from a generator that begins again in each sampler. With one seed for both, the second would
    add the noise of the first once more, and the picture would hold up to 40 % more noise than the model is told.
    """
    last = graph['6']['inputs']
    ways = {k: last[k] for k in ('steps', 'cfg', 'sampler_name', 'scheduler')}
    graph['38'] = _words(words, '', 1)
    graph['39'] = node('KSamplerAdvanced', model=['30' if '30' in graph else '1', 0], positive=['38', 0], negative=['38', 0], latent_image=last['latent_image'],
                       add_noise='enable', noise_seed=last['seed'], start_at_step=0, end_at_step=steps, return_with_leftover_noise='enable', **ways)
    graph['6'] = node('KSamplerAdvanced', model=last['model'], positive=last['positive'], negative=last['negative'], latent_image=['39', 0],
                      add_noise='disable', noise_seed=second_seed(last['seed']), start_at_step=steps, end_at_step=last['steps'], return_with_leftover_noise='disable', **ways)


def edit_graph(prompt, *, uploads, encoded, side, seed, steps, cfg, prefix, shaping=None, negative='', reuse=None, alpha=False, turbo=False, canvas=None,
               lead=None, tile=False, sampler=None, schedule=None):
    """encoded: the size at which the model sees each upload, from encoded_size(). The new picture has the first one, or the size of canvas.

    lead: (words, steps). These words draw the first steps alone, and the references join in for the rest. Only at cfg 1.
    """
    graph = _loaders()
    places = [picture_nodes(n) for n in range(1, len(uploads) + 1)]
    for (load, *_), name in zip(places, uploads):
        graph[load] = node('LoadImage', image=name)
    if cfg == 1:
        last = '5'
        for (load, scaled, coded, joined), (width, height) in zip(places, encoded, strict=True):
            graph[scaled] = node('ImageScale', image=[load, 0], upscale_method='lanczos', width=width, height=height, crop='disabled')
            graph[coded] = node('VAEEncode', pixels=[scaled, 0], vae=['3', 0])
            graph[joined] = node('ReferenceLatent', conditioning=[last, 0], latent=[coded, 0])
            last = joined
        graph['5'] = _words(prompt, negative, cfg, **{f'images.image_{n}': [scaled, 0] for n, (_, scaled, *_) in enumerate(places, 1)})
        graph['37'] = node('EmptyLatentImage', width=(canvas or encoded[0])[0], height=(canvas or encoded[0])[1], batch_size=1)
        positive = negative = [last, 0]
        latent = ['37', 0]
    else:
        graph['5'] = node('TextEncodeQwenImage21', clip=['2', 0], vae=['3', 0], prompt=prompt, negative_prompt=negative, resolution=side,
                          **{f'images.image_{n}': [load, 0] for n, (load, *_) in enumerate(places, 1)})
        positive, negative, latent = ['5', 0], ['5', 1], ['5', 2]
    graph['6'] = _sampler(graph, positive=positive, negative=negative, latent=latent, seed=seed, steps=steps, cfg=cfg,
                          shaping=shaping, reuse=reuse, tile=tile, references=True, turbo=(canvas or encoded[0]) if turbo else None, sampler=sampler, schedule=schedule)
    if lead:
        _led(graph, *lead)
    graph['8'] = node('SaveImage', images=_decoded(graph, tile=tile, alpha=alpha), filename_prefix=prefix)
    return graph


def refine_graph(prompt, *, upload, render, seed, steps, cfg, denoise, prefix, shaping=None, negative=NEGATIVE, reuse=None, turbo=False):
    """Enlarge a finished picture and repaint its fine detail. denoise is the share of the noise schedule that runs again."""
    graph = _loaders()
    graph['4'] = _words(prompt, negative, cfg)
    graph['5'] = node('LoadImage', image=upload)
    graph['26'] = node('ImageScale', image=['5', 0], upscale_method='lanczos', width=render[0], height=render[1], crop='center')
    graph['27'] = node('VAEEncode', pixels=['26', 0], vae=['3', 0])
    graph['6'] = _sampler(graph, positive=['4', 0], negative=['4', int(cfg != 1)], latent=['27', 0], seed=seed, steps=steps,
                          cfg=cfg, shaping=shaping, reuse=reuse, denoise=denoise, turbo=render if turbo else None)
    graph['9'] = node('SaveImage', images=_decoded(graph), filename_prefix=prefix)
    return graph
