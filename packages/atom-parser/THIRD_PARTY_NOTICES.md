# Third-party notices

The CommonJS build of `@0xintuition/atom-parser` (`dist/*.cjs`) includes code
from the following packages. The ES module build (`dist/*.js`) does not include
it; it imports `multiformats` as a regular dependency.

## multiformats

- Source: https://github.com/multiformats/js-multiformats (version 13.x)
- License: dual licensed under Apache-2.0 OR MIT. It is redistributed here under
  the MIT license below.

`multiformats` itself vendors two MIT-licensed modules, which are also included:

- `base-x`: Copyright (c) 2018 base-x contributors; Copyright (c) 2014-2018 The
  Bitcoin Core developers (base58.cpp).
- `varint` (https://github.com/chrisdickinson/varint): Copyright Chris Dickinson and
  varint contributors.

## MIT License

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
