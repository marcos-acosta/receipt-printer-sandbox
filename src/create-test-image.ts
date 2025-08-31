import { PNG } from "pngjs";
import { writeFileSync } from "fs";

// Create a simple test image programmatically
export function createTestImage(
  filename: string,
  width = 32,
  height = 16
): void {
  // Create a black and white test pattern
  const png = new PNG({ width, height });

  // Fill with test pattern
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = (width * y + x) << 2;

      // Create alternating pattern
      let isBlack = false;
      if (y < 4) {
        // Horizontal stripes
        isBlack = y % 2 === 0;
      } else if (y < 8) {
        // Vertical stripes
        isBlack = x % 2 === 0;
      } else if (y < 12) {
        // Checkerboard
        isBlack = (x + y) % 2 === 0;
      } else {
        // Solid sections
        isBlack = x < width / 2;
      }

      // Set RGBA values
      const color = isBlack ? 0 : 255;
      png.data[idx] = color; // R
      png.data[idx + 1] = color; // G
      png.data[idx + 2] = color; // B
      png.data[idx + 3] = 255; // A (fully opaque)
    }
  }

  // Write to file
  const buffer = PNG.sync.write(png);
  writeFileSync(filename, buffer);
  console.log(`Test image created: ${filename}`);
}

// Create test image if run directly
if (require.main === module) {
  createTestImage("test-pattern.png");
}
