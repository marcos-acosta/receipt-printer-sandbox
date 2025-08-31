#!/usr/bin/env npx ts-node

// TM-M30 Testing Utility
import { createPrinter, ImageUtil } from "./hello-world";
import { createTestImage } from "./create-test-image";
import { existsSync } from "fs";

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

    // Create small test image (64x32 pixels)
    const testImagePath = "test-small.png";
    if (!existsSync(testImagePath)) {
      createTestImage(testImagePath, 64, 32);
    }

    const imageUtil = new ImageUtil();
    const testImage = imageUtil.loadImageFromFileSystem(testImagePath);

    await printer.printMessage({
      text: "Small bitmap test:",
      image: testImage,
    });

    console.log("Small test completed");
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
    await printer.close();
  } catch (error) {
    console.error("Image test failed:", error);
  }
}

function printHelp() {
  console.log(`
TM-M30 Test Utility

USAGE:
  npx ts-node src/test-tm30.ts <command> [options]

COMMANDS:
  text                 Test text printing only
  minimal              Test tiny bitmap (16x8 pixels)
  small                Test small bitmap (64x32 pixels)  
  image <path>         Test your own image
  help                 Show this help

OPTIONS:
  --ip=<address>       Use network printer at IP address

EXAMPLES:
  npx ts-node src/test-tm30.ts text
  npx ts-node src/test-tm30.ts minimal
  npx ts-node src/test-tm30.ts small
  npx ts-node src/test-tm30.ts image my-photo.png
  npx ts-node src/test-tm30.ts text --ip=192.168.1.100
`);
}

// Run if called directly
if (require.main === module) {
  testTM30Images().catch(console.error);
}
