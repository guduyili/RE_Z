"""Run with Blender --background --factory-startup --python-exit-code 1 --python ..."""
import sys
from pathlib import Path

if __name__ == "__main__":
    sys.path.insert(0, str(Path(__file__).resolve().parent))
    import materials_pbr as m
    import numpy as np

    for name in m.NAMES:
        for channel, pixels in m.channels(name).items():
            image = m.texture("test", pixels, channel != "BaseColor")
            actual = np.asarray(image.pixels).reshape(m.N, m.N, 4)
            if actual[:, :, 0].std() < .005:
                raise AssertionError(f"{name} {channel} lost pixel variation {actual[0,0]}")
            if name == "WetConcrete" and channel == "Roughness":
                np.testing.assert_allclose([actual[:,:,0].min(), actual[:,:,0].max()], [.14, .88], atol=.005)
