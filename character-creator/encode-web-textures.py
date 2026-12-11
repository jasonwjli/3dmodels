import json
import sys

import bpy


with open(sys.argv[sys.argv.index("--") + 1], encoding="utf-8") as manifest:
    jobs = json.load(manifest)

scene = bpy.context.scene
scene.view_settings.view_transform = "Standard"
scene.view_settings.look = "None"
scene.view_settings.exposure = 0
scene.view_settings.gamma = 1
scene.render.dither_intensity = 0
settings = scene.render.image_settings
settings.file_format = "WEBP"
settings.color_mode = "RGBA"

for job in jobs:
    image = bpy.data.images.load(job["source"], check_existing=False)
    try:
        settings.quality = job["quality"]
        image.save_render(job["output"], scene=scene)
    finally:
        bpy.data.images.remove(image)
