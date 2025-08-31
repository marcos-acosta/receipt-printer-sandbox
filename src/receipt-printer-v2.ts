// Combined thermal printer library - single file version
// Original modules: types, escpos, network, usb, formatter, printer

import { PNG } from "pngjs";
import { readFileSync, statSync } from "fs";

// ===== TYPES =====
export interface MessageContent {
  name?: string;
  text?: string;
  image?: File;
  date?: string | Date;
  source?: string;
}

export interface PrinterConfig {
  ip?: string;
}

// ===== ESC/POS COMMAND BUILDER =====
export class ESCPOSEncoder {
  private buffer: Buffer[] = [];

  // Control commands
  private static readonly ESC = "\x1B";
  private static readonly GS = "\x1D";

  init(): this {
    this.buffer.push(Buffer.from(`${ESCPOSEncoder.ESC}@`));
    return this;
  }

  text(content: string): this {
    this.buffer.push(Buffer.from(content));
    return this;
  }

  newline(count = 1): this {
    this.buffer.push(Buffer.from("\n".repeat(count)));
    return this;
  }

  align(position: "left" | "center" | "right"): this {
    const codes = { left: "\x00", center: "\x01", right: "\x02" };
    this.buffer.push(Buffer.from(`${ESCPOSEncoder.ESC}a${codes[position]}`));
    return this;
  }

  bold(enabled = true): this {
    this.buffer.push(
      Buffer.from(`${ESCPOSEncoder.ESC}E${enabled ? "\x01" : "\x00"}`)
    );
    return this;
  }

  size(width: number, height: number): this {
    const w = Math.max(1, Math.min(8, width)) - 1;
    const h = Math.max(1, Math.min(8, height)) - 1;
    const size = (w << 4) | h;
    this.buffer.push(
      Buffer.from(`${ESCPOSEncoder.GS}!${String.fromCharCode(size)}`)
    );
    return this;
  }

  image(imageData: Buffer): this {
    this.buffer.push(imageData);
    return this;
  }

  cut(): this {
    // Epson printers use GS V A 0 for full cut
    this.buffer.push(Buffer.from(`${ESCPOSEncoder.GS}VA\x00`));
    return this;
  }

  getBuffer(): Buffer {
    return Buffer.concat(this.buffer);
  }

  clear(): this {
    this.buffer = [];
    return this;
  }
}

// ===== NETWORK ADAPTER =====
export class NetworkAdapter {
  private socket: any = null;
  private host: string;
  private port: number;
  private connected = false;

  constructor(host: string, port = 9100) {
    this.host = host;
    this.port = port;
  }

  async connect(): Promise<void> {
    if (this.connected && this.socket && !this.socket.destroyed) {
      return; // Already connected
    }

    const net = await import("net");
    this.socket = new net.Socket();

    // Set socket options for better reliability
    this.socket.setKeepAlive(true, 30000); // 30 second keepalive
    this.socket.setTimeout(10000); // 10 second timeout

    return new Promise((resolve, reject) => {
      const onConnect = () => {
        this.connected = true;
        this.socket.removeListener("error", onError);
        resolve();
      };

      const onError = (err: any) => {
        this.connected = false;
        this.socket.removeListener("connect", onConnect);
        reject(err);
      };

      this.socket.once("connect", onConnect);
      this.socket.once("error", onError);

      // Handle connection loss
      this.socket.on("close", () => {
        this.connected = false;
      });

      this.socket.on("end", () => {
        this.connected = false;
      });

      this.socket.connect(this.port, this.host);
    });
  }

  async write(data: Buffer): Promise<void> {
    // Try to reconnect if connection is lost
    if (!this.connected || this.socket.destroyed) {
      console.log("[🧾] Network connection lost, attempting to reconnect...");
      await this.connect();
    }

    return new Promise((resolve, reject) => {
      const onError = (err: any) => {
        this.connected = false;

        // If it's a connection error, try once to reconnect and retry
        if (
          err.code === "EPIPE" ||
          err.code === "ECONNRESET" ||
          err.code === "ENOTCONN"
        ) {
          console.log(
            `[🧾] Connection error (${err.code}), attempting recovery...`
          );

          // Try to reconnect and retry once
          this.connect()
            .then(() => {
              console.log("[🧾] Reconnected, retrying write...");
              return this.writeInternal(data);
            })
            .then(resolve)
            .catch(reject);
        } else {
          reject(err);
        }
      };

      this.socket.once("error", onError);
      this.writeInternal(data)
        .then(() => {
          this.socket.removeListener("error", onError);
          resolve();
        })
        .catch(() => {
          this.socket.removeListener("error", onError);
          onError(new Error("Write failed"));
        });
    });
  }

  private async writeInternal(data: Buffer): Promise<void> {
    return new Promise((resolve, reject) => {
      this.socket.write(data, (err: any) => {
        if (err) {
          reject(err);
          return;
        }

        // Ensure data is flushed to the printer
        if (this.socket.writableNeedDrain) {
          // Add timeout for drain event
          const drainTimeout = setTimeout(() => {
            resolve();
          }, 5000); // 5 second timeout

          this.socket.once("drain", () => {
            clearTimeout(drainTimeout);
            resolve();
          });
        } else {
          resolve();
        }
      });
    });
  }

  close(): void {
    this.connected = false;
    this.socket?.destroy();
  }
}

// ===== USB ADAPTER =====
// USB Setup Requirements:
// • Linux: Install libudev-dev (Ubuntu/Debian: sudo apt-get install build-essential libudev-dev)
// • Windows: Use Zadig to install WinUSB driver for your USB device
// • Without proper drivers, you'll get LIBUSB_ERROR_NOT_SUPPORTED when opening devices
//

import { getDeviceList } from "usb";
import path from "path";

export class USBAdapter {
  private device: any = null;
  private endpoint: any = null;

  constructor() {
    // Find first printer device
    const devices = getDeviceList();

    for (const device of devices) {
      try {
        if (this.isPrinter(device)) {
          this.device = device;
          break;
        }
      } catch (e) {
        // Skip devices that can't be read
      }
    }

    if (!this.device) {
      throw new Error("No USB printer found");
    }
  }

  private isPrinter(device: any): boolean {
    try {
      const descriptor = device.deviceDescriptor;
      const vendorId = descriptor.idVendor;

      // Check for known thermal printer vendors
      const thermalPrinterVendors = [
        0x04b8, // Epson
        0x0456, // Analog Devices
        0x0416, // Winbond Electronics
        0x0519, // Star Micronics
        0x0dd4, // Custom
      ];

      if (thermalPrinterVendors.includes(vendorId)) {
        return true;
      }

      const config = device.configDescriptor;
      if (!config?.interfaces) {
        return false;
      }

      for (const iface of config.interfaces) {
        for (const setting of iface) {
          // Check for printer class (7) or vendor-specific (255) which some thermal printers use
          if (
            setting.bInterfaceClass === 7 ||
            setting.bInterfaceClass === 255
          ) {
            return true;
          }
        }
      }
      return false;
    } catch (e) {
      return false;
    }
  }

  async connect(): Promise<void> {
    this.device.open();

    const config = this.device.configDescriptor;
    for (const iface of config.interfaces) {
      const setting = iface[0];

      // Accept printer class (7) or vendor-specific (255)
      if (setting.bInterfaceClass === 7 || setting.bInterfaceClass === 255) {
        try {
          const interface_ = this.device.interface(setting.bInterfaceNumber);
          interface_.claim();

          const outEndpoint = setting.endpoints.find(
            (ep: any) => (ep.bEndpointAddress & 0x80) === 0
          );
          if (outEndpoint) {
            this.endpoint = interface_.endpoint(outEndpoint.bEndpointAddress);
            return;
          }
        } catch (e) {
          continue;
        }
      }
    }

    throw new Error("No usable endpoint found");
  }

  async write(data: Buffer): Promise<void> {
    // Send the main data
    await new Promise<void>((resolve, reject) => {
      this.endpoint.transfer(data, (error: any) => {
        if (error) {
          reject(error);
        } else {
          resolve();
        }
      });
    });

    // Give the printer time to process the data
    await new Promise((resolve) => setTimeout(resolve, 100));
  }

  close(): void {
    this.device?.close();
  }
}

// ===== MESSAGE FORMATTER =====
export class MessageFormatter {
  private encoder = new ESCPOSEncoder();

  async formatMessage(content: MessageContent): Promise<Buffer> {
    this.encoder.clear();

    // Initialize
    this.encoder.init();

    // Format date
    const dateToFormat = content.date ? new Date(content.date) : new Date();
    const formattedDateTime = dateToFormat.toLocaleString("en-US", {
      year: "numeric",
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
      hour12: true,
      timeZone: "America/New_York",
    });

    // Auto-set source to "voicemail" if date is provided but source isn't
    const source =
      content.date && !content.source ? "voicemail" : content.source;

    // Date header with source
    const headerText = source
      ? `${formattedDateTime} (${source})`
      : formattedDateTime;

    this.encoder.align("left").bold(true).text(headerText).newline();

    // Name section (no "From:" prefix)
    if (content.name) {
      this.encoder.text(this.normalizeText(content.name)).newline();
    }

    this.encoder.bold(false).newline();

    // Text content with wrapping
    if (content.text) {
      this.encoder.align("left");
      const wrappedText = this.wrapText(content.text, 48);
      this.encoder.text(wrappedText).newline(2);
    }

    // Image processing
    if (content.image) {
      try {
        const imageData = await this.processImage(content.image);
        this.encoder.image(imageData);
      } catch (error) {
        console.error("[🧾] Image processing failed:", error);
        this.encoder.align("center").text("[Image Error]").newline(2);
      }
    }

    // Footer
    this.encoder.newline(3).cut();

    return this.encoder.getBuffer();
  }

  private normalizeText(text: string): string {
    return text
      .replace(/[""]/g, '"')
      .replace(/['']/g, "'")
      .replace(/[–—]/g, "-")
      .replace(/…/g, "...");
  }

  private wrapText(text: string, width: number): string {
    // Normalize Unicode characters first
    text = this.normalizeText(text);

    const words = text.split(" ");
    const lines: string[] = [];
    let currentLine = "";

    for (const word of words) {
      const testLine = currentLine ? `${currentLine} ${word}` : word;
      if (testLine.length <= width) {
        currentLine = testLine;
      } else {
        if (currentLine) lines.push(currentLine);
        currentLine = word;
      }
    }

    if (currentLine) lines.push(currentLine);
    return lines.join("\n");
  }

  private async processImage(imageFile: File): Promise<Buffer> {
    // Convert File to PNG
    const arrayBuffer = await imageFile.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);
    const png = PNG.sync.read(buffer);

    // Convert to ESC/POS bitmap
    return this.convertToBitmap(png);
  }

  private convertToBitmap(png: PNG): Buffer {
    const { width, height, data } = png;

    // Constants
    const PIXELS_PER_BYTE = 8;
    const RGBA_CHANNELS = 4;

    // Calculate dimensions
    const widthInBytes = Math.ceil(width / PIXELS_PER_BYTE);

    // Pre-allocate bitmap data
    const bitmapData = new Uint8Array(widthInBytes * height);
    let bitmapIndex = 0;

    // Convert image data to thermal printer bitmap
    for (let y = 0; y < height; y++) {
      const rowOffset = y * width * RGBA_CHANNELS;

      for (let byteX = 0; byteX < widthInBytes; byteX++) {
        let byte = 0;
        const pixelXStart = byteX * PIXELS_PER_BYTE;

        // Pack 8 horizontal pixels into each byte (MSB first)
        for (let bit = 0; bit < PIXELS_PER_BYTE; bit++) {
          const pixelX = pixelXStart + bit;

          if (pixelX < width) {
            const pixelOffset = rowOffset + pixelX * RGBA_CHANNELS;

            // Ensure we're within bounds of the data array
            if (pixelOffset + 3 < data.length) {
              // For pre-dithered B&W images: check alpha and red channel only
              // Black pixel = opaque (alpha > 0) and red channel = 0
              const alpha = data[pixelOffset + 3];
              const red = data[pixelOffset];
              if (
                alpha !== undefined &&
                red !== undefined &&
                alpha > 0 &&
                red === 0
              ) {
                byte |= 0x80 >> bit;
              }
            }
          }
        }

        bitmapData[bitmapIndex++] = byte;
      }
    }

    // Build GS v 0 raster command
    // Format: GS v 0 m xL xH yL yH [bitmap data]
    const command = Buffer.concat([
      Buffer.from([
        0x1d,
        0x76,
        0x30, // GS v 0
        0x00, // m: normal scale
        widthInBytes & 0xff, // xL: width low byte
        (widthInBytes >> 8) & 0xff, // xH: width high byte
        height & 0xff, // yL: height low byte
        (height >> 8) & 0xff, // yH: height high byte
      ]),
      Buffer.from(bitmapData),
    ]);

    return command;
  }
}

// ===== PRINTER CONSTANTS =====
const TM30_CONSTANTS = {
  MAX_WIDTH_PIXELS: 512, // Safe max width for TM-M30 (actual is 576)
  MAX_MEMORY_BYTES: 4096, // 8KB memory limit for bitmaps
  GRAYSCALE_THRESHOLD: 128, // Threshold for black/white conversion
  CHUNK_DELAY_MS: 2000, // Delay between image chunks
  BITS_PER_BYTE: 8, // Number of bits per byte
} as const;

// ===== PRINTER =====
export class Printer {
  private adapter: USBAdapter | NetworkAdapter | null = null;
  private formatter = new MessageFormatter();
  private config: PrinterConfig;
  private initialized = false;

  constructor(config: PrinterConfig = {}) {
    this.config = config;
  }

  async initialize(): Promise<void> {
    if (this.initialized) return;

    try {
      if (this.config.ip) {
        // Network printer specified
        this.adapter = new NetworkAdapter(this.config.ip);
        await this.adapter.connect();
        console.log(`[🧾] Network printer connected (${this.config.ip})`);
      } else {
        // Try USB
        try {
          this.adapter = new USBAdapter();
          await this.adapter.connect();
          console.log("[🧾] USB printer connected");
        } catch (usbError) {
          console.log("[🧾] USB failed:", (usbError as Error).message);
          throw new Error("USB failed. Use --ip=<address>");
        }
      }

      this.initialized = true;
    } catch (error) {
      console.error("[🧾] Failed to initialize printer:", error);
      throw error;
    }
  }

  async printMessage(content: MessageContent): Promise<void> {
    await this.ensureInitialized();

    const commands = await this.formatter.formatMessage(content);
    await this.adapter!.write(commands);

    const size =
      commands.length < 100
        ? `${commands.length}B`
        : `${(commands.length / 1024).toFixed(1)}KB`;
    console.log(`[🧾] Message printed (${size})`);
  }

  // Direct access methods for advanced printing
  async writeRaw(buffer: Buffer): Promise<void> {
    await this.ensureInitialized();
    await this.adapter!.write(buffer);
  }

  async printText(text: string): Promise<void> {
    await this.ensureInitialized();
    const encoder = new ESCPOSEncoder();
    const commands = encoder.init().text(text).newline().getBuffer();
    await this.adapter!.write(commands);
  }

  async cutPaper(): Promise<void> {
    await this.ensureInitialized();
    const encoder = new ESCPOSEncoder();
    const commands = encoder.cut().getBuffer();
    await this.adapter!.write(commands);
  }

  async printImageChunked(imageFile: File): Promise<void> {
    await this.ensureInitialized();

    // Convert File to PNG
    const arrayBuffer = await imageFile.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);
    const png = PNG.sync.read(buffer);

    console.log(`Processing image: ${png.width}x${png.height}`);

    // Initialize printer with tight line spacing for seamless chunks
    const initBuffer = Buffer.from([
      0x1b,
      0x40, // ESC @ - Initialize
      0x1b,
      0x33,
      0x00, // ESC 3 0 - Set line spacing to 0
    ]);
    await this.adapter!.write(initBuffer);

    // Warm-up sequence: print a small test pattern to stabilize the printer
    console.log("Warming up printer...");
    const warmupPattern = this.createWarmupPattern();
    await this.adapter!.write(warmupPattern);
    await new Promise((resolve) => setTimeout(resolve, 1000)); // Wait for warmup to complete

    // Calculate maximum height that fits in memory limit
    const maxWidth = Math.min(png.width, TM30_CONSTANTS.MAX_WIDTH_PIXELS);
    const widthInBytes = Math.ceil(maxWidth / TM30_CONSTANTS.BITS_PER_BYTE);
    const maxHeight = Math.floor(
      TM30_CONSTANTS.MAX_MEMORY_BYTES / widthInBytes
    );

    console.log(
      `Max chunk size: ${maxWidth}x${maxHeight} (${widthInBytes} bytes wide)`
    );

    // Process image in chunks
    let currentY = 0;
    let chunkNum = 1;

    while (currentY < png.height) {
      const chunkHeight = Math.min(maxHeight, png.height - currentY);
      console.log(
        `Processing chunk ${chunkNum}: ${maxWidth}x${chunkHeight} at y=${currentY}`
      );

      const chunkBuffer = this.createImageChunk(
        png,
        0,
        currentY,
        maxWidth,
        chunkHeight
      );
      await this.adapter!.write(chunkBuffer);

      currentY += chunkHeight;
      chunkNum++;

      // Only add delay between chunks, not after the last one
      if (currentY < png.height) {
        await new Promise((resolve) =>
          setTimeout(resolve, TM30_CONSTANTS.CHUNK_DELAY_MS)
        );
      }
    }

    console.log(`Image printed in ${chunkNum - 1} chunks`);

    // Reset line spacing to default
    const resetBuffer = Buffer.from([0x1b, 0x32]); // ESC 2
    await this.adapter!.write(resetBuffer);
  }

  private createWarmupPattern(): Buffer {
    // Create a small test pattern to warm up the print head
    const width = 64; // Small width in pixels
    const height = 8; // Small height
    const widthInBytes = Math.ceil(width / TM30_CONSTANTS.BITS_PER_BYTE);
    const bitmapData = new Uint8Array(widthInBytes * height);

    // Create alternating pattern
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < widthInBytes; x++) {
        bitmapData[y * widthInBytes + x] = y % 2 === 0 ? 0x55 : 0xaa; // Alternating patterns
      }
    }

    // Create ESC/POS command for warmup
    return Buffer.concat([
      Buffer.from([0x1d, 0x76, 0x30]), // GS v 0
      Buffer.from([0x00]), // Normal mode
      Buffer.from([widthInBytes & 0xff, (widthInBytes >> 8) & 0xff]), // Width
      Buffer.from([height & 0xff, (height >> 8) & 0xff]), // Height
      Buffer.from(bitmapData),
    ]);
  }

  private createImageChunk(
    png: PNG,
    startX: number,
    startY: number,
    width: number,
    height: number
  ): Buffer {
    const widthInBytes = Math.ceil(width / TM30_CONSTANTS.BITS_PER_BYTE);
    const bitmapData = new Uint8Array(widthInBytes * height);

    // Convert chunk to bitmap with black/white threshold
    for (let y = 0; y < height; y++) {
      for (let byteX = 0; byteX < widthInBytes; byteX++) {
        let byte = 0;

        for (let bit = 0; bit < TM30_CONSTANTS.BITS_PER_BYTE; bit++) {
          const pixelX = startX + byteX * TM30_CONSTANTS.BITS_PER_BYTE + bit;
          const pixelY = startY + y;

          if (pixelX < png.width && pixelY < png.height) {
            const idx = (pixelY * png.width + pixelX) * 4;
            const r = png.data[idx];
            const g = png.data[idx + 1];
            const b = png.data[idx + 2];
            const alpha = png.data[idx + 3];

            // Convert to grayscale and threshold
            if (alpha > 0) {
              const gray = r * 0.299 + g * 0.587 + b * 0.114;
              if (gray < TM30_CONSTANTS.GRAYSCALE_THRESHOLD) {
                byte |= 0x80 >> bit; // Set bit for black pixel
              }
            }
          }
        }

        bitmapData[y * widthInBytes + byteX] = byte;
      }
    }

    // Create ESC/POS command for this chunk
    return Buffer.concat([
      Buffer.from([0x1d, 0x76, 0x30]), // GS v 0
      Buffer.from([0x00]), // Normal mode
      Buffer.from([widthInBytes & 0xff, (widthInBytes >> 8) & 0xff]), // Width
      Buffer.from([height & 0xff, (height >> 8) & 0xff]), // Height
      Buffer.from(bitmapData),
    ]);
  }

  async getStatus(): Promise<{ online: boolean }> {
    return { online: this.initialized };
  }

  private async ensureInitialized(): Promise<void> {
    if (!this.initialized) {
      await this.initialize();
    }
  }

  async close(): Promise<void> {
    this.adapter?.close();
    this.adapter = null;
    this.initialized = false;
  }
}

// ===== IMAGE UTIL =====
export class ImageUtil {
  loadImageFromFileSystem(filePath: string): File {
    try {
      const buffer = readFileSync(filePath);
      const stats = statSync(filePath);

      // Determine MIME type from extension
      const ext = path.extname(filePath).toLowerCase();
      const mimeTypes: { [key: string]: string } = {
        ".jpg": "image/jpeg",
        ".jpeg": "image/jpeg",
        ".png": "image/png",
        ".gif": "image/gif",
        ".webp": "image/webp",
        ".bmp": "image/bmp",
      };

      const mimeType = mimeTypes[ext] || "application/octet-stream";
      const filename = path.basename(filePath);

      // Note: In Node.js, you might need a File polyfill
      // or use a library like 'formdata-node' for proper File support
      const file = new File([buffer], filename, {
        type: mimeType,
        lastModified: stats.mtime.getTime(),
      });

      console.log("Image loaded from filesystem:", file);
      return file;
    } catch (error) {
      console.error("Failed to load image from filesystem:", error);
      throw error;
    }
  }
}

// ===== MAIN API =====
// Global instance
let printerInstance: Printer | null = null;

export function createPrinter(config: PrinterConfig = {}): Printer {
  if (!printerInstance) {
    printerInstance = new Printer(config);
  }
  return printerInstance;
}
