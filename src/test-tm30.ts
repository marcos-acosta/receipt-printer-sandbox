#!/usr/bin/env npx ts-node

// TM-M30 Testing Utility
import { createPrinter, ImageUtil } from "./receipt-printer-v2";
import { createTestImage } from "./create-test-image";
import { existsSync, readFileSync, writeFileSync } from "fs";
import { PNG } from "pngjs";

async function testTM30Images() {
  console.log("TM-M30 Test Utility");
  console.log("===================");

  const args = process.argv.slice(2);
  const command = args[0];
  const imagePath = args[1];
  const printerIP = args.find((arg) => arg.startsWith("--ip="))?.split("=")[1];

  switch (command) {
    case "text":
      await testText(printerIP);
      break;

    case "minimal":
      await testMinimal(printerIP);
      break;

    case "small":
      await testSmall(printerIP);
      break;

    case "image":
      if (!imagePath) {
        console.error(
          "Please provide an image path: npm run test-image <image-path>"
        );
        process.exit(1);
      }
      await testImage(imagePath, printerIP);
      break;

    case "scaled":
      if (!imagePath) {
        console.error(
          "Please provide an image path: npm run test-scaled <image-path> [size]"
        );
        process.exit(1);
      }
      const sizeArg = args[2];
      const size = sizeArg ? parseInt(sizeArg) : 128;
      await testScaled(imagePath, printerIP, size);
      break;

    case "chunked":
      if (!imagePath) {
        console.error(
          "Please provide an image path: npm run test-chunked <image-path>"
        );
        process.exit(1);
      }
      await testChunked(imagePath, printerIP);
      break;

    case "scaled-chunked":
      if (!imagePath) {
        console.error(
          "Please provide an image path: npm run test-scaled-chunked <image-path> [size]"
        );
        process.exit(1);
      }
      const scaledSize = args[2] ? parseInt(args[2]) : 512;
      await testScaledChunked(imagePath, printerIP, scaledSize);
      break;

    case "help":
    default:
      printHelp();
      break;
  }
}

async function testText(printerIP?: string) {
  try {
    const config = printerIP ? { ip: printerIP } : {};
    const printer = createPrinter(config);
    await printer.initialize();

    await printer.printMessage({
      text: "TM-M30 Text Test\nIf you see this, basic printing works.",
    });

    console.log("Text test completed");
    await printer.cutPaper();
    await printer.close();
  } catch (error) {
    console.error("Text test failed:", error);
  }
}

async function testMinimal(printerIP?: string) {
  try {
    const config = printerIP ? { ip: printerIP } : {};
    const printer = createPrinter(config);
    await printer.initialize();

    // Create minimal test image (16x8 pixels)
    const testImagePath = "test-minimal.png";
    if (!existsSync(testImagePath)) {
      createTestImage(testImagePath, 16, 8);
    }

    const imageUtil = new ImageUtil();
    const testImage = imageUtil.loadImageFromFileSystem(testImagePath);

    await printer.printMessage({
      text: "Minimal bitmap test:",
      image: testImage,
    });

    console.log("Minimal test completed");
    await printer.cutPaper();
    await printer.close();
  } catch (error) {
    console.error("Minimal test failed:", error);
  }
}

async function testSmall(printerIP?: string) {
  try {
    const config = printerIP ? { ip: printerIP } : {};
    const printer = createPrinter(config);
    await printer.initialize();

    // Create small test image (128x64 pixels)
    const testImagePath = "test-small.png";
    // if (!existsSync(testImagePath)) {
    createTestImage(testImagePath, 512, 128);
    // }

    const imageUtil = new ImageUtil();
    const testImage = imageUtil.loadImageFromFileSystem(testImagePath);

    await printer.printMessage({
      text: "Small bitmap test:",
      image: testImage,
    });

    console.log("Small test completed");
    await printer.cutPaper();
    await printer.close();
  } catch (error) {
    console.error("Small test failed:", error);
  }
}

async function testImage(imagePath: string, printerIP?: string) {
  try {
    const config = printerIP ? { ip: printerIP } : {};
    const printer = createPrinter(config);
    await printer.initialize();

    const imageUtil = new ImageUtil();
    const image = imageUtil.loadImageFromFileSystem(imagePath);

    await printer.printMessage({
      text: "Custom image test:",
      image: image,
    });

    console.log("Image test completed");
    await printer.cutPaper();
    await printer.close();
  } catch (error) {
    console.error("Image test failed:", error);
  }
}

async function testScaled(imagePath: string, printerIP?: string, size = 128) {
  try {
    const config = printerIP ? { ip: printerIP } : {};
    const printer = createPrinter(config);
    await printer.initialize();

    // Load and scale the image
    const scaledImagePath = `scaled-${size}-${Date.now()}.png`;
    await scaleImageToSize(imagePath, scaledImagePath, size);

    const imageUtil = new ImageUtil();
    const image = imageUtil.loadImageFromFileSystem(scaledImagePath);

    await printer.printMessage({
      text: `Scaled image test (${size}x${size}):`,
      image: image,
    });

    console.log(`Scaled test completed (${size}x${size})`);
    await printer.cutPaper();
    await printer.close();

    // Clean up temporary file
    const fs = require("fs");
    fs.unlinkSync(scaledImagePath);
  } catch (error) {
    console.error("Scaled test failed:", error);
  }
}

async function testChunked(imagePath: string, printerIP?: string) {
  try {
    const config = printerIP ? { ip: printerIP } : {};
    const printer = createPrinter(config);
    await printer.initialize();

    await printer.printText("Chunked image test (automatic height splitting):");

    const imageUtil = new ImageUtil();
    const image = imageUtil.loadImageFromFileSystem(imagePath);

    await printer.printImageChunked(image);

    console.log("Chunked test completed");
    await printer.cutPaper();
    await printer.close();
  } catch (error) {
    console.error("Chunked test failed:", error);
  }
}

async function testScaledChunked(
  imagePath: string,
  printerIP?: string,
  size = 512
) {
  try {
    const config = printerIP ? { ip: printerIP } : {};
    const printer = createPrinter(config);
    await printer.initialize();

    await printer.printText(
      `Scaled + chunked test (${size}x${size} with auto chunking):`
    );

    // Scale the image first
    const scaledImagePath = `scaled-chunked-${size}-${Date.now()}.png`;
    await scaleImageToSize(imagePath, scaledImagePath, size);

    const imageUtil = new ImageUtil();
    const scaledImage = imageUtil.loadImageFromFileSystem(scaledImagePath);

    // Use chunked printing on the scaled image
    await printer.printImageChunked(scaledImage);

    console.log(`Scaled + chunked test completed (${size}x${size})`);
    await printer.cutPaper();
    await printer.close();

    // Clean up temporary file
    const fs = require("fs");
    fs.unlinkSync(scaledImagePath);
  } catch (error) {
    console.error("Scaled + chunked test failed:", error);
  }
}

async function scaleImageToSize(
  inputPath: string,
  outputPath: string,
  size: number
): Promise<void> {
  const buffer = readFileSync(inputPath);
  const png = PNG.sync.read(buffer);

  // Create new PNG with specified size
  const scaled = new PNG({ width: size, height: size });

  // Simple nearest neighbor scaling
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const srcX = Math.floor((x * png.width) / size);
      const srcY = Math.floor((y * png.height) / size);

      const srcIdx = (srcY * png.width + srcX) * 4;
      const destIdx = (y * size + x) * 4;

      // Convert to grayscale then to pure black/white
      const r = png.data[srcIdx];
      const g = png.data[srcIdx + 1];
      const b = png.data[srcIdx + 2];
      const alpha = png.data[srcIdx + 3];

      // Convert to grayscale using standard weights
      const gray = r * 0.299 + g * 0.587 + b * 0.114;

      // Convert to pure black or white (threshold at 128)
      const bw = gray < 128 ? 0 : 255;

      scaled.data[destIdx] = bw; // R
      scaled.data[destIdx + 1] = bw; // G
      scaled.data[destIdx + 2] = bw; // B
      scaled.data[destIdx + 3] = alpha; // A
    }
  }

  const scaledBuffer = PNG.sync.write(scaled);
  writeFileSync(outputPath, scaledBuffer);
}

async function createTile(
  inputPath: string,
  outputPath: string,
  startX: number,
  startY: number,
  tileSize: number,
  sourceSize: number
): Promise<void> {
  const buffer = readFileSync(inputPath);
  const png = PNG.sync.read(buffer);

  // Create tile PNG
  const tile = new PNG({ width: tileSize, height: tileSize });

  // Copy pixels from source to tile
  for (let y = 0; y < tileSize; y++) {
    for (let x = 0; x < tileSize; x++) {
      const srcX = startX + x;
      const srcY = startY + y;

      const destIdx = (y * tileSize + x) * 4;

      // If source pixel exists, copy it; otherwise use white
      if (srcX < sourceSize && srcY < sourceSize) {
        const srcIdx = (srcY * sourceSize + srcX) * 4;
        tile.data[destIdx] = png.data[srcIdx]; // R
        tile.data[destIdx + 1] = png.data[srcIdx + 1]; // G
        tile.data[destIdx + 2] = png.data[srcIdx + 2]; // B
        tile.data[destIdx + 3] = png.data[srcIdx + 3]; // A
      } else {
        // Fill with white for areas outside source image
        tile.data[destIdx] = 255; // R
        tile.data[destIdx + 1] = 255; // G
        tile.data[destIdx + 2] = 255; // B
        tile.data[destIdx + 3] = 255; // A
      }
    }
  }

  const tileBuffer = PNG.sync.write(tile);
  writeFileSync(outputPath, tileBuffer);
}

function printHelp() {
  console.log(`
TM-M30 Test Utility

USAGE:
  npx ts-node src/test-tm30.ts <command> [options]

COMMANDS:
  text                 Test text printing only
  minimal              Test tiny bitmap (16x8 pixels)
  small                Test small bitmap (128x64 pixels)  
  image <path>         Test your own image (original size)
  scaled <path> [size] Test your image scaled to NxN (default 128)
  tiled <path> [size] [tileSize] Test large image broken into tiles
  chunked <path>       Test large image with automatic height chunking
  scaled-chunked <path> [size] Scale image to NxN then use chunked printing
  help                 Show this help

OPTIONS:
  --ip=<address>       Use network printer at IP address

EXAMPLES:
  npx ts-node src/test-tm30.ts text
  npx ts-node src/test-tm30.ts minimal
  npx ts-node src/test-tm30.ts small
  npx ts-node src/test-tm30.ts image my-photo.png
  npx ts-node src/test-tm30.ts scaled my-photo.png
  npx ts-node src/test-tm30.ts scaled my-photo.png 256
  npx ts-node src/test-tm30.ts tiled my-photo.png 512 256
  npx ts-node src/test-tm30.ts chunked my-photo.png
  npx ts-node src/test-tm30.ts scaled-chunked my-photo.png 1024
  npx ts-node src/test-tm30.ts text --ip=192.168.1.100
`);
}

// Run if called directly
if (require.main === module) {
  testTM30Images().catch(console.error);
}
