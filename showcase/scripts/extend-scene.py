#!/usr/bin/env python3
"""Local-only side plates from the source's own empty desert frame. The portrait track is untouched."""
import pathlib
import subprocess
import sys
import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter1d, map_coordinates

W, H, SIDE = 360, 640, 420
FULL = W + 2 * SIDE
HORIZON_T = (0, 2.35, 3.05, 3.5, 4, 4.5, 5.5, 6, 6.5, 7, 7.7)
HORIZON_Y = (391, 394, 430, 459, 465, 474, 470, 431, 374, 353, 347)


def side(frame, donor, y_horizon, right):
    ys, distance = np.indices((H, SIDE), dtype=np.float32)
    # A perspective-aware reprojected clean plate, not a reflected tower or enlarged rig.
    f = np.where(ys < y_horizon, ys * 391 / y_horizon,
                 391 + (ys - y_horizon) * (H - 391) / (H - y_horizon))
    x = 15 + distance * .72 + 12 * np.sin(ys / 116 + (1.9 if right else 0.1))
    if right:
        x = 338 - distance * .72 + 12 * np.sin(ys / 133 + 2.5)
    plate = np.stack([map_coordinates(donor[:, :, k], (f, x), order=1, mode='reflect') for k in range(3)], axis=2)
    # Match the actual time-dependent sky color and horizon. Match sky/ground against
    # the edge only at low frequency so vehicles and rig legs aren't copied outward.
    strip = frame[:, -7:] if right else frame[:, :7]
    edge = frame[:, -1] if right else frame[:, 0]
    row_delta = gaussian_filter1d(np.median(strip, axis=1) - plate[:, 0], 11, axis=0)
    plate += row_delta[:, None] * (0.35 + 0.65 * np.exp(-distance[...,None] / 120))
    # Heal the join outside the original frame. Match the outer join to the original edge.
    near = np.exp(-distance[..., None] / 4.5)
    plate = plate * (1 - near) + edge[:, None] * near
    plate = np.uint8(np.clip(plate, 0, 255))
    return plate if right else plate[:, ::-1]


def main():
    source, target = sys.argv[1:3]
    target = pathlib.Path(target)
    target.mkdir(parents=True, exist_ok=True)
    decode = subprocess.Popen(['ffmpeg','-v','error','-i',source,'-vf','scale=360:640','-pix_fmt','rgb24','-f','rawvideo','-'], stdout=subprocess.PIPE)
    framesize = W*H*3
    donor = None
    batch = None
    for i in range(231):
        raw = decode.stdout.read(framesize)
        if len(raw) != framesize:
            raise RuntimeError(f'Expected source frame {i}')
        frame = np.frombuffer(raw, dtype=np.uint8).reshape(H,W,3).astype(np.float32)
        if donor is None:
            donor = frame.copy()
            # The first shot already contains the central base outline. Remove it
            # from the donor plate; it remains only in the unaltered central frame.
            rows, cols = np.indices((H, W), dtype=np.float32)
            repair = np.clip((rows - 452) / 19, 0, 1) * np.clip((577 - rows) / 24, 0, 1)
            repair *= np.clip((cols - 12) / 24, 0, 1) * np.clip((345 - cols) / 24, 0, 1)
            sample_y = np.clip(542 + (rows - 452) * 0.62, 0, H - 1)
            sample_x = np.clip(cols * 0.83 + 20 + 12 * np.sin(rows / 23), 0, W - 1)
            patch = np.stack([map_coordinates(frame[:, :, k], (sample_y, sample_x), order=1, mode='reflect') for k in range(3)], axis=2)
            donor = donor * (1 - repair[..., None]) + patch * repair[..., None]
        horizon = np.interp(i/30,HORIZON_T,HORIZON_Y)
        left = side(frame,donor,horizon,False)
        right = side(frame,donor,horizon,True)
        # Feather the join across the outer 15 pixels of each portrait edge.
        # Keep the tower, all other central pixels, and camera proportions intact.
        center = frame.copy()
        band = 15
        weight = (np.cos(np.linspace(0, np.pi, band, dtype=np.float32)) * .5 + .5)[None,:,None]
        center[:,:band] = center[:,:band] * (1-weight) + left[:,-band:][:,::-1] * weight
        center[:,-band:] = center[:,-band:] * (1-weight[:,::-1]) + right[:,:band][:,::-1] * weight[:,::-1]
        pixels = np.concatenate((left,center.astype(np.uint8),right),axis=1)
        image = Image.fromarray(pixels)
        if i % 3 == 0:
            batch = Image.new('RGB',(FULL,H*3))
        batch.paste(image,(0,i%3*H))
        if i == 0 or i == 230:
            image.save(target.parent / ('wide-start.webp' if i == 0 else 'wide-complete.webp'),quality=82)
        if i % 3 == 2:
            batch.save(target / f'{i//3:02d}.webp',quality=77,method=3)
    decode.stdout.close()
    if decode.wait():
        raise RuntimeError('Source decoding failed')

if __name__ == '__main__':
    main()
