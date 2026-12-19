import { a as __exportAll, i as __esmMin, o as __toCommonJS, r as __commonJSMin } from "./index-B1ujYg4a.js";
// node_modules/seek-bzip/lib/bitreader.js
var require_bitreader = /* @__PURE__ */ __commonJSMin(((exports, module) => {
	var BITMASK = [
		0,
		1,
		3,
		7,
		15,
		31,
		63,
		127,
		255
	];
	var BitReader = function(stream) {
		this.stream = stream;
		this.bitOffset = 0;
		this.curByte = 0;
		this.hasByte = false;
	};
	BitReader.prototype._ensureByte = function() {
		if (!this.hasByte) {
			this.curByte = this.stream.readByte();
			this.hasByte = true;
		}
	};
	BitReader.prototype.read = function(bits) {
		var result = 0;
		while (bits > 0) {
			this._ensureByte();
			var remaining = 8 - this.bitOffset;
			if (bits >= remaining) {
				result <<= remaining;
				result |= BITMASK[remaining] & this.curByte;
				this.hasByte = false;
				this.bitOffset = 0;
				bits -= remaining;
			} else {
				result <<= bits;
				var shift = remaining - bits;
				result |= (this.curByte & BITMASK[bits] << shift) >> shift;
				this.bitOffset += bits;
				bits = 0;
			}
		}
		return result;
	};
	BitReader.prototype.seek = function(pos) {
		var n_bit = pos % 8;
		var n_byte = (pos - n_bit) / 8;
		this.bitOffset = n_bit;
		this.stream.seek(n_byte);
		this.hasByte = false;
	};
	BitReader.prototype.pi = function() {
		var buf = new Buffer(6), i = 0;
		for (; i < buf.length; i++) buf[i] = this.read(8);
		return buf.toString("hex");
	};
	module.exports = BitReader;
}));
// node_modules/seek-bzip/lib/stream.js
var require_stream = /* @__PURE__ */ __commonJSMin(((exports, module) => {
	var Stream = function() {};
	/** Returns the next byte, or -1 for EOF. */
	Stream.prototype.readByte = function() {
		throw new Error("abstract method readByte() not implemented");
	};
	/** Attempts to fill the buffer; returns number of bytes read, or
	*  -1 for EOF. */
	Stream.prototype.read = function(buffer, bufOffset, length) {
		var bytesRead = 0;
		while (bytesRead < length) {
			var c = this.readByte();
			if (c < 0) return bytesRead === 0 ? -1 : bytesRead;
			buffer[bufOffset++] = c;
			bytesRead++;
		}
		return bytesRead;
	};
	Stream.prototype.seek = function(new_pos) {
		throw new Error("abstract method seek() not implemented");
	};
	Stream.prototype.writeByte = function(_byte) {
		throw new Error("abstract method readByte() not implemented");
	};
	Stream.prototype.write = function(buffer, bufOffset, length) {
		var i = 0;
		for (; i < length; i++) this.writeByte(buffer[bufOffset++]);
		return length;
	};
	Stream.prototype.flush = function() {};
	module.exports = Stream;
}));
// node_modules/seek-bzip/lib/crc32.js
var require_crc32 = /* @__PURE__ */ __commonJSMin(((exports, module) => {
	module.exports = (function() {
		/**
		* A static CRC lookup table
		*/
		var crc32Lookup = new Uint32Array([
			0,
			79764919,
			0x9823b6e,
			0xd4326d9,
			319059676,
			398814059,
			445009330,
			507990021,
			638119352,
			583659535,
			797628118,
			726387553,
			890018660,
			835552979,
			0x3c8ea00a,
			944750013,
			0x4c11db70,
			0x48d0c6c7,
			0x4593e01e,
			0x4152fda9,
			0x5f15adac,
			0x5bd4b01b,
			0x569796c2,
			0x52568b75,
			0x6a1936c8,
			0x6ed82b7f,
			0x639b0da6,
			0x675a1011,
			0x791d4014,
			0x7ddc5da3,
			0x709f7b7a,
			0x745e66cd,
			0x9823b6e0,
			0x9ce2ab57,
			0x91a18d8e,
			0x95609039,
			0x8b27c03c,
			0x8fe6dd8b,
			0x82a5fb52,
			0x8664e6e5,
			0xbe2b5b58,
			0xbaea46ef,
			0xb7a96036,
			0xb3687d81,
			0xad2f2d84,
			0xa9ee3033,
			0xa4ad16ea,
			0xa06c0b5d,
			0xd4326d90,
			0xd0f37027,
			0xddb056fe,
			0xd9714b49,
			0xc7361b4c,
			0xc3f706fb,
			0xceb42022,
			0xca753d95,
			0xf23a8028,
			0xf6fb9d9f,
			0xfbb8bb46,
			0xff79a6f1,
			0xe13ef6f4,
			0xe5ffeb43,
			0xe8bccd9a,
			0xec7dd02d,
			881225847,
			809987520,
			0x3d044b19,
			969234094,
			662832811,
			591600412,
			771767749,
			717299826,
			311336399,
			374308984,
			453813921,
			533576470,
			25881363,
			88864420,
			0x808d07d,
			0xcc9cdca,
			0x7897ab07,
			0x7c56b6b0,
			0x71159069,
			0x75d48dde,
			0x6b93dddb,
			0x6f52c06c,
			0x6211e6b5,
			0x66d0fb02,
			0x5e9f46bf,
			0x5a5e5b08,
			0x571d7dd1,
			0x53dc6066,
			0x4d9b3063,
			0x495a2dd4,
			0x44190b0d,
			0x40d816ba,
			0xaca5c697,
			0xa864db20,
			0xa527fdf9,
			0xa1e6e04e,
			0xbfa1b04b,
			0xbb60adfc,
			0xb6238b25,
			0xb2e29692,
			0x8aad2b2f,
			0x8e6c3698,
			0x832f1041,
			0x87ee0df6,
			0x99a95df3,
			0x9d684044,
			0x902b669d,
			0x94ea7b2a,
			0xe0b41de7,
			0xe4750050,
			0xe9362689,
			0xedf73b3e,
			0xf3b06b3b,
			0xf771768c,
			0xfa325055,
			0xfef34de2,
			0xc6bcf05f,
			0xc27dede8,
			0xcf3ecb31,
			0xcbffd686,
			0xd5b88683,
			0xd1799b34,
			0xdc3abded,
			0xd8fba05a,
			0x690ce0ee,
			0x6dcdfd59,
			0x608edb80,
			0x644fc637,
			0x7a089632,
			0x7ec98b85,
			0x738aad5c,
			0x774bb0eb,
			0x4f040d56,
			0x4bc510e1,
			0x46863638,
			0x42472b8f,
			0x5c007b8a,
			0x58c1663d,
			0x558240e4,
			0x51435d53,
			622672798,
			568075817,
			748617968,
			677256519,
			907627842,
			853037301,
			0x3f9b762c,
			995781531,
			51762726,
			0x7d4cb91,
			0xa97ed48,
			0xe56f0ff,
			269590778,
			349224269,
			429104020,
			491947555,
			0xf12f560e,
			0xf5ee4bb9,
			0xf8ad6d60,
			0xfc6c70d7,
			0xe22b20d2,
			0xe6ea3d65,
			0xeba91bbc,
			0xef68060b,
			0xd727bbb6,
			0xd3e6a601,
			0xdea580d8,
			0xda649d6f,
			0xc423cd6a,
			0xc0e2d0dd,
			0xcda1f604,
			0xc960ebb3,
			0xbd3e8d7e,
			0xb9ff90c9,
			0xb4bcb610,
			0xb07daba7,
			0xae3afba2,
			0xaafbe615,
			0xa7b8c0cc,
			0xa379dd7b,
			0x9b3660c6,
			0x9ff77d71,
			0x92b45ba8,
			0x9675461f,
			0x8832161a,
			0x8cf30bad,
			0x81b02d74,
			0x857130c3,
			0x5d8a9099,
			0x594b8d2e,
			0x5408abf7,
			0x50c9b640,
			0x4e8ee645,
			0x4a4ffbf2,
			0x470cdd2b,
			0x43cdc09c,
			0x7b827d21,
			0x7f436096,
			0x7200464f,
			0x76c15bf8,
			0x68860bfd,
			0x6c47164a,
			0x61043093,
			0x65c52d24,
			295390185,
			358241886,
			404320391,
			483945776,
			43990325,
			0x65e2082,
			0xb1d065b,
			0xfdc1bec,
			932423249,
			861060070,
			0x3e119d3f,
			986742920,
			613929101,
			542559546,
			756411363,
			701822548,
			0xc5a92679,
			0xc1683bce,
			0xcc2b1d17,
			0xc8ea00a0,
			0xd6ad50a5,
			0xd26c4d12,
			0xdf2f6bcb,
			0xdbee767c,
			0xe3a1cbc1,
			0xe760d676,
			0xea23f0af,
			0xeee2ed18,
			0xf0a5bd1d,
			0xf464a0aa,
			0xf9278673,
			0xfde69bc4,
			0x89b8fd09,
			0x8d79e0be,
			0x803ac667,
			0x84fbdbd0,
			0x9abc8bd5,
			0x9e7d9662,
			0x933eb0bb,
			0x97ffad0c,
			0xafb010b1,
			0xab710d06,
			0xa6322bdf,
			0xa2f33668,
			0xbcb4666d,
			0xb8757bda,
			0xb5365d03,
			0xb1f740b4
		]);
		var CRC32 = function() {
			/**
			* The current CRC
			*/
			var crc = 0xffffffff;
			/**
			* @return The current CRC
			*/
			this.getCRC = function() {
				return ~crc >>> 0;
			};
			/**
			* Update the CRC with a single byte
			* @param value The value to update the CRC with
			*/
			this.updateCRC = function(value) {
				crc = crc << 8 ^ crc32Lookup[(crc >>> 24 ^ value) & 255];
			};
			/**
			* Update the CRC with a sequence of identical bytes
			* @param value The value to update the CRC with
			* @param count The number of bytes
			*/
			this.updateCRCRun = function(value, count) {
				while (count-- > 0) crc = crc << 8 ^ crc32Lookup[(crc >>> 24 ^ value) & 255];
			};
		};
		return CRC32;
	})();
}));
// node_modules/seek-bzip/package.json
var package_exports = /* @__PURE__ */ __exportAll({
	bin: () => bin,
	contributors: () => contributors,
	default: () => package_default,
	dependencies: () => dependencies,
	description: () => description,
	devDependencies: () => devDependencies,
	directories: () => directories,
	license: () => "MIT",
	main: () => main,
	name: () => name,
	repository: () => repository,
	scripts: () => scripts,
	version: () => version
}), name, version, contributors, description, main, repository, bin, directories, dependencies, devDependencies, scripts, package_default;
var init_package = __esmMin((() => {
	name = "seek-bzip";
	version = "2.0.0";
	contributors = [
		"C. Scott Ananian (http://cscott.net)",
		"Eli Skeggs",
		"Kevin Kwok",
		"Rob Landley (http://landley.net)"
	];
	description = "a pure-JavaScript Node.JS module for random-access decoding bzip2 data";
	main = "./lib/index.js";
	repository = {
		"type": "git",
		"url": "https://github.com/cscott/seek-bzip.git"
	};
	bin = {
		"seek-bunzip": "./bin/seek-bunzip",
		"seek-table": "./bin/seek-bzip-table"
	};
	directories = { "test": "test" };
	dependencies = { "commander": "^6.0.0" };
	devDependencies = {
		"fibers": "^5.0.0",
		"mocha": "^8.1.0"
	};
	scripts = { "test": "mocha" };
	package_default = {
		name,
		version,
		contributors,
		description,
		main,
		repository,
		license: "MIT",
		bin,
		directories,
		dependencies,
		devDependencies,
		scripts
	};
}));
// node_modules/seek-bzip/lib/index.js
var require_lib = /* @__PURE__ */ __commonJSMin(((exports, module) => {
	var BitReader = require_bitreader();
	var Stream = require_stream();
	var CRC32 = require_crc32();
	var pjson = (init_package(), __toCommonJS(package_exports).default);
	var MAX_HUFCODE_BITS = 20;
	var MAX_SYMBOLS = 258;
	var SYMBOL_RUNA = 0;
	var SYMBOL_RUNB = 1;
	var MIN_GROUPS = 2;
	var MAX_GROUPS = 6;
	var GROUP_SIZE = 50;
	var WHOLEPI = "314159265359";
	var SQRTPI = "177245385090";
	var mtf = function(array, index) {
		var src = array[index], i = index;
		for (; i > 0; i--) array[i] = array[i - 1];
		array[0] = src;
		return src;
	};
	var Err = {
		OK: 0,
		LAST_BLOCK: -1,
		NOT_BZIP_DATA: -2,
		UNEXPECTED_INPUT_EOF: -3,
		UNEXPECTED_OUTPUT_EOF: -4,
		DATA_ERROR: -5,
		OUT_OF_MEMORY: -6,
		OBSOLETE_INPUT: -7,
		END_OF_BLOCK: -8
	};
	var ErrorMessages = {};
	ErrorMessages[Err.LAST_BLOCK] = "Bad file checksum";
	ErrorMessages[Err.NOT_BZIP_DATA] = "Not bzip data";
	ErrorMessages[Err.UNEXPECTED_INPUT_EOF] = "Unexpected input EOF";
	ErrorMessages[Err.UNEXPECTED_OUTPUT_EOF] = "Unexpected output EOF";
	ErrorMessages[Err.DATA_ERROR] = "Data error";
	ErrorMessages[Err.OUT_OF_MEMORY] = "Out of memory";
	ErrorMessages[Err.OBSOLETE_INPUT] = "Obsolete (pre 0.9.5) bzip format not supported.";
	var _throw = function(status, optDetail) {
		var msg = ErrorMessages[status] || "unknown error";
		if (optDetail) msg += ": " + optDetail;
		var e = new TypeError(msg);
		e.errorCode = status;
		throw e;
	};
	var Bunzip = function(inputStream, outputStream) {
		this.writePos = this.writeCurrent = this.writeCount = 0;
		this._start_bunzip(inputStream, outputStream);
	};
	Bunzip.prototype._init_block = function() {
		if (!this._get_next_block()) {
			this.writeCount = -1;
			return false;
		}
		this.blockCRC = new CRC32();
		return true;
	};
	Bunzip.prototype._start_bunzip = function(inputStream, outputStream) {
		var buf = new Buffer(4);
		if (inputStream.read(buf, 0, 4) !== 4 || String.fromCharCode(buf[0], buf[1], buf[2]) !== "BZh") _throw(Err.NOT_BZIP_DATA, "bad magic");
		var level = buf[3] - 48;
		if (level < 1 || level > 9) _throw(Err.NOT_BZIP_DATA, "level out of range");
		this.reader = new BitReader(inputStream);
		this.dbufSize = 1e5 * level;
		this.nextoutput = 0;
		this.outputStream = outputStream;
		this.streamCRC = 0;
	};
	Bunzip.prototype._get_next_block = function() {
		var i, j, k;
		var reader = this.reader;
		var h = reader.pi();
		if (h === SQRTPI) return false;
		if (h !== WHOLEPI) _throw(Err.NOT_BZIP_DATA);
		this.targetBlockCRC = reader.read(32) >>> 0;
		this.streamCRC = (this.targetBlockCRC ^ (this.streamCRC << 1 | this.streamCRC >>> 31)) >>> 0;
		if (reader.read(1)) _throw(Err.OBSOLETE_INPUT);
		var origPointer = reader.read(24);
		if (origPointer > this.dbufSize) _throw(Err.DATA_ERROR, "initial position out of bounds");
		var t = reader.read(16);
		var symToByte = new Buffer(256), symTotal = 0;
		for (i = 0; i < 16; i++) if (t & 1 << 15 - i) {
			var o = i * 16;
			k = reader.read(16);
			for (j = 0; j < 16; j++) if (k & 1 << 15 - j) symToByte[symTotal++] = o + j;
		}
		var groupCount = reader.read(3);
		if (groupCount < MIN_GROUPS || groupCount > MAX_GROUPS) _throw(Err.DATA_ERROR);
		var nSelectors = reader.read(15);
		if (nSelectors === 0) _throw(Err.DATA_ERROR);
		var mtfSymbol = new Buffer(256);
		for (i = 0; i < groupCount; i++) mtfSymbol[i] = i;
		var selectors = new Buffer(nSelectors);
		for (i = 0; i < nSelectors; i++) {
			for (j = 0; reader.read(1); j++) if (j >= groupCount) _throw(Err.DATA_ERROR);
			selectors[i] = mtf(mtfSymbol, j);
		}
		var symCount = symTotal + 2;
		var groups = [], hufGroup;
		for (j = 0; j < groupCount; j++) {
			var length = new Buffer(symCount), temp = new Uint16Array(MAX_HUFCODE_BITS + 1);
			t = reader.read(5);
			for (i = 0; i < symCount; i++) {
				for (;;) {
					if (t < 1 || t > MAX_HUFCODE_BITS) _throw(Err.DATA_ERROR);
					if (!reader.read(1)) break;
					if (!reader.read(1)) t++;
					else t--;
				}
				length[i] = t;
			}
			var minLen = maxLen = length[0], maxLen;
			for (i = 1; i < symCount; i++) if (length[i] > maxLen) maxLen = length[i];
			else if (length[i] < minLen) minLen = length[i];
			hufGroup = {};
			groups.push(hufGroup);
			hufGroup.permute = new Uint16Array(MAX_SYMBOLS);
			hufGroup.limit = new Uint32Array(MAX_HUFCODE_BITS + 2);
			hufGroup.base = new Uint32Array(MAX_HUFCODE_BITS + 1);
			hufGroup.minLen = minLen;
			hufGroup.maxLen = maxLen;
			var pp = 0;
			for (i = minLen; i <= maxLen; i++) {
				temp[i] = hufGroup.limit[i] = 0;
				for (t = 0; t < symCount; t++) if (length[t] === i) hufGroup.permute[pp++] = t;
			}
			for (i = 0; i < symCount; i++) temp[length[i]]++;
			pp = t = 0;
			for (i = minLen; i < maxLen; i++) {
				pp += temp[i];
				hufGroup.limit[i] = pp - 1;
				pp <<= 1;
				t += temp[i];
				hufGroup.base[i + 1] = pp - t;
			}
			hufGroup.limit[maxLen + 1] = Number.MAX_VALUE;
			hufGroup.limit[maxLen] = pp + temp[maxLen] - 1;
			hufGroup.base[minLen] = 0;
		}
		var byteCount = /* @__PURE__ */ new Uint32Array(256);
		for (i = 0; i < 256; i++) mtfSymbol[i] = i;
		var runPos = 0, dbufCount = 0, selector = 0, uc;
		var dbuf = this.dbuf = new Uint32Array(this.dbufSize);
		symCount = 0;
		for (;;) {
			if (!symCount--) {
				symCount = GROUP_SIZE - 1;
				if (selector >= nSelectors) _throw(Err.DATA_ERROR);
				hufGroup = groups[selectors[selector++]];
			}
			i = hufGroup.minLen;
			j = reader.read(i);
			for (;; i++) {
				if (i > hufGroup.maxLen) _throw(Err.DATA_ERROR);
				if (j <= hufGroup.limit[i]) break;
				j = j << 1 | reader.read(1);
			}
			j -= hufGroup.base[i];
			if (j < 0 || j >= MAX_SYMBOLS) _throw(Err.DATA_ERROR);
			var nextSym = hufGroup.permute[j];
			if (nextSym === SYMBOL_RUNA || nextSym === SYMBOL_RUNB) {
				if (!runPos) {
					runPos = 1;
					t = 0;
				}
				if (nextSym === SYMBOL_RUNA) t += runPos;
				else t += 2 * runPos;
				runPos <<= 1;
				continue;
			}
			if (runPos) {
				runPos = 0;
				if (dbufCount + t > this.dbufSize) _throw(Err.DATA_ERROR);
				uc = symToByte[mtfSymbol[0]];
				byteCount[uc] += t;
				while (t--) dbuf[dbufCount++] = uc;
			}
			if (nextSym > symTotal) break;
			if (dbufCount >= this.dbufSize) _throw(Err.DATA_ERROR);
			i = nextSym - 1;
			uc = mtf(mtfSymbol, i);
			uc = symToByte[uc];
			byteCount[uc]++;
			dbuf[dbufCount++] = uc;
		}
		if (origPointer < 0 || origPointer >= dbufCount) _throw(Err.DATA_ERROR);
		j = 0;
		for (i = 0; i < 256; i++) {
			k = j + byteCount[i];
			byteCount[i] = j;
			j = k;
		}
		for (i = 0; i < dbufCount; i++) {
			uc = dbuf[i] & 255;
			dbuf[byteCount[uc]] |= i << 8;
			byteCount[uc]++;
		}
		var pos = 0, current = 0, run = 0;
		if (dbufCount) {
			pos = dbuf[origPointer];
			current = pos & 255;
			pos >>= 8;
			run = -1;
		}
		this.writePos = pos;
		this.writeCurrent = current;
		this.writeCount = dbufCount;
		this.writeRun = run;
		return true;
	};
	Bunzip.prototype._read_bunzip = function(outputBuffer, len) {
		var copies, previous, outbyte;
		if (this.writeCount < 0) return 0;
		var dbuf = this.dbuf, pos = this.writePos, current = this.writeCurrent, dbufCount = this.writeCount;
		this.outputsize;
		var run = this.writeRun;
		while (dbufCount) {
			dbufCount--;
			previous = current;
			pos = dbuf[pos];
			current = pos & 255;
			pos >>= 8;
			if (run++ === 3) {
				copies = current;
				outbyte = previous;
				current = -1;
			} else {
				copies = 1;
				outbyte = current;
			}
			this.blockCRC.updateCRCRun(outbyte, copies);
			while (copies--) {
				this.outputStream.writeByte(outbyte);
				this.nextoutput++;
			}
			if (current != previous) run = 0;
		}
		this.writeCount = dbufCount;
		if (this.blockCRC.getCRC() !== this.targetBlockCRC) _throw(Err.DATA_ERROR, "Bad block CRC (got " + this.blockCRC.getCRC().toString(16) + " expected " + this.targetBlockCRC.toString(16) + ")");
		return this.nextoutput;
	};
	var coerceInputStream = function(input) {
		if ("readByte" in input) return input;
		var inputStream = new Stream();
		inputStream.pos = 0;
		inputStream.readByte = function() {
			return input[this.pos++];
		};
		inputStream.seek = function(pos) {
			this.pos = pos;
		};
		inputStream.eof = function() {
			return this.pos >= input.length;
		};
		return inputStream;
	};
	var coerceOutputStream = function(output) {
		var outputStream = new Stream();
		var resizeOk = true;
		if (output) {
			if (typeof output === "number") {
				outputStream.buffer = new Buffer(output);
				resizeOk = false;
			} else if ("writeByte" in output) return output;
			else {
				outputStream.buffer = output;
				resizeOk = false;
			}
		} else outputStream.buffer = new Buffer(16384);
		outputStream.pos = 0;
		outputStream.writeByte = function(_byte) {
			if (resizeOk && this.pos >= this.buffer.length) {
				var newBuffer = new Buffer(this.buffer.length * 2);
				this.buffer.copy(newBuffer);
				this.buffer = newBuffer;
			}
			this.buffer[this.pos++] = _byte;
		};
		outputStream.getBuffer = function() {
			if (this.pos !== this.buffer.length) {
				if (!resizeOk) throw new TypeError("outputsize does not match decoded input");
				var newBuffer = new Buffer(this.pos);
				this.buffer.copy(newBuffer, 0, 0, this.pos);
				this.buffer = newBuffer;
			}
			return this.buffer;
		};
		outputStream._coerced = true;
		return outputStream;
	};
	Bunzip.Err = Err;
	Bunzip.decode = function(input, output, multistream) {
		var inputStream = coerceInputStream(input);
		var outputStream = coerceOutputStream(output);
		var bz = new Bunzip(inputStream, outputStream);
		while (true) {
			if ("eof" in inputStream && inputStream.eof()) break;
			if (bz._init_block()) bz._read_bunzip();
			else {
				var targetStreamCRC = bz.reader.read(32) >>> 0;
				if (targetStreamCRC !== bz.streamCRC) _throw(Err.DATA_ERROR, "Bad stream CRC (got " + bz.streamCRC.toString(16) + " expected " + targetStreamCRC.toString(16) + ")");
				if (multistream && "eof" in inputStream && !inputStream.eof()) bz._start_bunzip(inputStream, outputStream);
				else break;
			}
		}
		if ("getBuffer" in outputStream) return outputStream.getBuffer();
	};
	Bunzip.decodeBlock = function(input, pos, output) {
		var inputStream = coerceInputStream(input);
		var outputStream = coerceOutputStream(output);
		var bz = new Bunzip(inputStream, outputStream);
		bz.reader.seek(pos);
		if (bz._get_next_block()) {
			bz.blockCRC = new CRC32();
			bz.writeCopies = 0;
			bz._read_bunzip();
		}
		if ("getBuffer" in outputStream) return outputStream.getBuffer();
	};
	Bunzip.table = function(input, callback, multistream) {
		var inputStream = new Stream();
		inputStream.delegate = coerceInputStream(input);
		inputStream.pos = 0;
		inputStream.readByte = function() {
			this.pos++;
			return this.delegate.readByte();
		};
		if (inputStream.delegate.eof) inputStream.eof = inputStream.delegate.eof.bind(inputStream.delegate);
		var outputStream = new Stream();
		outputStream.pos = 0;
		outputStream.writeByte = function() {
			this.pos++;
		};
		var bz = new Bunzip(inputStream, outputStream);
		var blockSize = bz.dbufSize;
		while (true) {
			if ("eof" in inputStream && inputStream.eof()) break;
			var position = inputStream.pos * 8 + bz.reader.bitOffset;
			if (bz.reader.hasByte) position -= 8;
			if (bz._init_block()) {
				var start = outputStream.pos;
				bz._read_bunzip();
				callback(position, outputStream.pos - start);
			} else {
				bz.reader.read(32);
				if (multistream && "eof" in inputStream && !inputStream.eof()) {
					bz._start_bunzip(inputStream, outputStream);
					console.assert(bz.dbufSize === blockSize, "shouldn't change block size within multistream file");
				} else break;
			}
		}
	};
	Bunzip.Stream = Stream;
	Bunzip.version = pjson.version;
	Bunzip.license = pjson.license;
	module.exports = Bunzip;
}));
export default require_lib();
