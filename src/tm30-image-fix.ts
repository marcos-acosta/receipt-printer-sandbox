// Enhanced Image Processing for Epson TM-M30
// This module provides improved image handling specifically for TM-M30 compatibility

import { PNG } from "pngjs";

export class TM30ImageProcessor {
  // TM-M30 specific constants
  private static readonly MAX_WIDTH = 384; // pixels
  private static readonly PRINT_WIDTH_MM = 80; // 80mm paper
  private static readonly DPI = 203; // TM-M30 resolution

  /**
   * Process image for TM-M30 with improved compatibility
   */
  processImageForTM30(png: PNG): Buffer {
    console.log(`[🖼️] Processing image for TM-M30: ${png.width}x${png.height}`);

    // Step 1: Resize if necessary
    let processedPng = png;
    if (png.width > TM30ImageProcessor.MAX_WIDTH) {
      processedPng = this.resizeImageMaintainAspect(
        png,
        TM30ImageProcessor.MAX_WIDTH
      );
      console.log(
        `[🖼️] Resized to: ${processedPng.width}x${processedPng.height}`
      );
    }

    // Step 2: Convert to high-quality monochrome
    const { bitmapData, widthInBytes, height } =
      this.convertToMonochromeAdvanced(processedPng);

    // Step 3: Create TM-M30 compatible command
    return this.createTM30BitmapCommand(bitmapData, widthInBytes, height);
  }

  /**
   * High-quality image resizing with aspect ratio preservation
   */
  private resizeImageMaintainAspect(png: PNG, maxWidth: number): PNG {
    const aspectRatio = png.height / png.width;
    const newWidth = Math.min(maxWidth, png.width);
    const newHeight = Math.round(newWidth * aspectRatio);

    return this.resizeImageBilinear(png, newWidth, newHeight);
  }

  /**
   * Bilinear interpolation for better image quality
   */
  private resizeImageBilinear(
    png: PNG,
    newWidth: number,
    newHeight: number
  ): PNG {
    const resized = new PNG({ width: newWidth, height: newHeight });

    const xRatio = png.width / newWidth;
    const yRatio = png.height / newHeight;

    for (let y = 0; y < newHeight; y++) {
      for (let x = 0; x < newWidth; x++) {
        const srcX = x * xRatio;
        const srcY = y * yRatio;

        const x1 = Math.floor(srcX);
        const y1 = Math.floor(srcY);
        const x2 = Math.min(x1 + 1, png.width - 1);
        const y2 = Math.min(y1 + 1, png.height - 1);

        const fx = srcX - x1;
        const fy = srcY - y1;

        for (let c = 0; c < 4; c++) {
          // RGBA channels
          const p1 = png.data[(y1 * png.width + x1) * 4 + c];
          const p2 = png.data[(y1 * png.width + x2) * 4 + c];
          const p3 = png.data[(y2 * png.width + x1) * 4 + c];
          const p4 = png.data[(y2 * png.width + x2) * 4 + c];

          const interpolated =
            p1 * (1 - fx) * (1 - fy) +
            p2 * fx * (1 - fy) +
            p3 * (1 - fx) * fy +
            p4 * fx * fy;

          resized.data[(y * newWidth + x) * 4 + c] = Math.round(interpolated);
        }
      }
    }

    return resized;
  }

  /**
   * Advanced monochrome conversion with Atkinson dithering
   * (Often better than Floyd-Steinberg for thermal printers)
   */
  private convertToMonochromeAdvanced(png: PNG): {
    bitmapData: Uint8Array;
    widthInBytes: number;
    height: number;
  } {
    const { width, height, data } = png;
    const widthInBytes = Math.ceil(width / 8);
    const bitmapData = new Uint8Array(widthInBytes * height);

    // Create error buffer for dithering
    const errorBuffer = new Float32Array(width * height);

    // Atkinson dithering pattern (often works better for thermal printers)
    const ditherPattern = [
      { x: 1, y: 0, weight: 1 / 8 },
      { x: 2, y: 0, weight: 1 / 8 },
      { x: -1, y: 1, weight: 1 / 8 },
      { x: 0, y: 1, weight: 1 / 8 },
      { x: 1, y: 1, weight: 1 / 8 },
      { x: 0, y: 2, weight: 1 / 8 },
    ];

    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const pixelIndex = y * width + x;
        const dataIndex = pixelIndex * 4;

        // Convert to grayscale with better weights for perceived brightness
        const r = data[dataIndex];
        const g = data[dataIndex + 1];
        const b = data[dataIndex + 2];
        const alpha = data[dataIndex + 3];

        // Handle transparency (white background)
        if (alpha < 128) {
          continue; // Skip transparent pixels (remain white)
        }

        // Improved grayscale conversion
        let gray = r * 0.299 + g * 0.587 + b * 0.114;

        // Add accumulated error
        gray += errorBuffer[pixelIndex];

        // Apply threshold
        const isBlack = gray < 128;
        const newGray = isBlack ? 0 : 255;
        const error = gray - newGray;

        // Distribute error using Atkinson dithering
        for (const { x: dx, y: dy, weight } of ditherPattern) {
          const newX = x + dx;
          const newY = y + dy;

          if (newX >= 0 && newX < width && newY >= 0 && newY < height) {
            const errorIndex = newY * width + newX;
            errorBuffer[errorIndex] += error * weight;
          }
        }

        // Set pixel in bitmap
        if (isBlack) {
          const byteIndex = y * widthInBytes + Math.floor(x / 8);
          const bitIndex = 7 - (x % 8);
          bitmapData[byteIndex] |= 1 << bitIndex;
        }
      }
    }

    return { bitmapData, widthInBytes, height };
  }

  /**
   * Create TM-M30 optimized bitmap command
   * Uses GS ( L command which often works better than GS v 0
   */
  private createTM30BitmapCommand(
    bitmapData: Uint8Array,
    widthInBytes: number,
    height: number
  ): Buffer {
    // Try GS ( L command first (often more reliable on newer Epson printers)
    const dataLength = 10 + bitmapData.length;

    return Buffer.concat([
      // Initialize printer
      Buffer.from([0x1b, 0x40]), // ESC @ (Initialize)

      // Set line spacing to prevent gaps
      Buffer.from([0x1b, 0x33, 0x00]), // ESC 3 n (set line spacing to 0)

      // Graphics command: GS ( L
      Buffer.from([
        0x1d,
        0x28,
        0x4c, // GS ( L
        dataLength & 0xff,
        (dataLength >> 8) & 0xff,
        (dataLength >> 16) & 0xff,
        (dataLength >> 24) & 0xff,
        0x30,
        0x70,
        0x30, // Function 112: Print raster data
        0x01,
        0x01, // bx=1, by=1 (normal zoom)
        0x49,
        0x31, // Color mode: monochrome
        widthInBytes & 0xff,
        (widthInBytes >> 8) & 0xff,
        height & 0xff,
        (height >> 8) & 0xff,
      ]),

      // Bitmap data
      Buffer.from(bitmapData),

      // Reset line spacing
      Buffer.from([0x1b, 0x32]), // ESC 2 (default line spacing)

      // Add some spacing after image
      Buffer.from([0x0a, 0x0a]), // Two line feeds
    ]);
  }

  /**
   * Alternative bitmap command for maximum compatibility
   */
  createFallbackBitmapCommand(
    bitmapData: Uint8Array,
    widthInBytes: number,
    height: number
  ): Buffer {
    // Use older ESC * command which has broader compatibility
    const commands: Buffer[] = [
      Buffer.from([0x1b, 0x40]), // Initialize
      Buffer.from([0x1b, 0x33, 0x00]), // Set line spacing
    ];

    // Process image in 8-pixel-high bands
    for (let y = 0; y < height; y += 8) {
      const bandHeight = Math.min(8, height - y);

      // ESC * 0 (8-dot single-density graphics)
      commands.push(
        Buffer.from([
          0x1b,
          0x2a,
          0x00,
          widthInBytes & 0xff,
          (widthInBytes >> 8) & 0xff,
        ])
      );

      // Convert horizontal bytes to vertical columns
      for (let x = 0; x < widthInBytes * 8; x++) {
        let columnByte = 0;

        for (let bit = 0; bit < bandHeight; bit++) {
          const pixelY = y + bit;
          const byteX = Math.floor(x / 8);
          const bitX = 7 - (x % 8);

          if (byteX < widthInBytes && pixelY < height) {
            const sourceByte = bitmapData[pixelY * widthInBytes + byteX];
            if (sourceByte & (1 << bitX)) {
              columnByte |= 1 << bit;
            }
          }
        }

        commands.push(Buffer.from([columnByte]));
      }

      commands.push(Buffer.from([0x0a])); // Line feed
    }

    commands.push(Buffer.from([0x1b, 0x32])); // Reset line spacing
    commands.push(Buffer.from([0x0a, 0x0a])); // Extra spacing

    return Buffer.concat(commands);
  }

  /**
   * Create test pattern for printer verification
   */
  createTestPattern(): Buffer {
    // Create a much smaller, simpler test pattern first
    const widthInPixels = 96; // Reasonable width for TM-M30
    const height = 16; // Small height for testing
    const widthInBytes = Math.ceil(widthInPixels / 8); // 12 bytes per line
    const bitmapData = new Uint8Array(widthInBytes * height);

    // Create a simple pattern that's easier to debug
    for (let y = 0; y < height; y++) {
      for (let byteX = 0; byteX < widthInBytes; byteX++) {
        let byte = 0;

        // Pack 8 pixels into each byte
        for (let bit = 0; bit < 8; bit++) {
          const pixelX = byteX * 8 + bit;
          let isBlack = false;

          if (pixelX < widthInPixels) {
            if (y < 4) {
              // Top section: horizontal stripes
              isBlack = y % 2 === 0;
            } else if (y < 8) {
              // Second section: vertical stripes
              isBlack = pixelX % 2 === 0;
            } else if (y < 12) {
              // Third section: checkerboard
              isBlack = (pixelX + y) % 2 === 0;
            } else {
              // Bottom section: alternating bytes
              isBlack = byteX % 2 === 0;
            }
          }

          if (isBlack) {
            byte |= 0x80 >> bit; // Set bit (MSB first)
          }
        }

        bitmapData[y * widthInBytes + byteX] = byte;
      }
    }

    return this.createTM30BitmapCommand(bitmapData, widthInBytes, height);
  }
}

// Enhanced message formatter that uses the new image processor
export class TM30MessageFormatter {
  private imageProcessor = new TM30ImageProcessor();

  async processImageForMessage(imageFile: File): Promise<Buffer> {
    try {
      // Convert File to PNG
      const arrayBuffer = await imageFile.arrayBuffer();
      const buffer = Buffer.from(arrayBuffer);
      const png = PNG.sync.read(buffer);

      console.log(`[🖼️] Original image: ${png.width}x${png.height}`);

      // Process with TM-M30 optimizations
      return this.imageProcessor.processImageForTM30(png);
    } catch (error) {
      console.error("[🖼️] Image processing failed:", error);

      // Return fallback text
      return Buffer.concat([
        Buffer.from([0x1b, 0x40]), // Initialize
        Buffer.from([0x1b, 0x61, 0x01]), // Center align
        Buffer.from("[Image processing failed]"),
        Buffer.from([0x0a, 0x0a]),
        Buffer.from([0x1b, 0x61, 0x00]), // Left align
      ]);
    }
  }

  createTestPattern(): Buffer {
    return this.imageProcessor.createTestPattern();
  }
}
