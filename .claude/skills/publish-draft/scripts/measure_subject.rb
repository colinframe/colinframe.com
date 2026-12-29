#!/usr/bin/env ruby
# frozen_string_literal: true
#
# Find a rough bounding box for the part of a cover that carries meaning.
#
# fit_cover.rb and check_crops.js both need a --subject box. Getting it by
# eye is fine, but most covers that need one have an obvious high-contrast
# subject against a plain surround - a pale sign, white title type, a book
# jacket - and that is cheap to find.
#
# This prints a box and an ASCII sketch so you can sanity-check it before
# trusting it. It is a starting point, not an oracle: look at the sketch,
# and if the box is wrong, pass different --mode or --threshold values, or
# just measure by eye in an image editor.
#
# The analysis runs on a downsampled copy, which is why it needs no numeric
# library. Measured on the two covers in images/posts, shrinking a 5469px
# source to 600px moves the resulting box by about ten source pixels - far
# inside the tolerance that matters, since the question is only ever whether
# a crop clears the subject by tens of pixels.
#
# Usage:
#   measure_subject.rb IMAGE [--mode light|dark|warm] [--coverage 0.10]
#                      [--threshold N] [--inset 0.04] [--sample 600]

require 'optparse'
require 'open3'

opts = { mode: 'light', coverage: 0.10, inset: 0.04, sample: 600 }
OptionParser.new do |o|
  o.banner = 'usage: measure_subject.rb IMAGE [options]'
  o.on('--mode MODE', %w[light dark warm],
       'what the subject looks like (light, dark, warm)') { |v| opts[:mode] = v }
  o.on('--threshold N', Integer, 'override the per-mode threshold') { |v| opts[:threshold] = v }
  o.on('--coverage F', Float,
       'how dense a row or column must be, as a fraction of the densest ' \
       'one, before it counts as part of the subject') { |v| opts[:coverage] = v }
  o.on('--inset F', Float,
       'fraction of each edge to ignore when looking for ink inside ' \
       'the subject (tape, borders, vignetting)') { |v| opts[:inset] = v }
  o.on('--sample PX', Integer, 'width to analyse at (default 600)') { |v| opts[:sample] = v }
  o.on('-h', '--help') { puts o; exit }
end.parse!

image = ARGV.shift or abort('need an image path')

def run(*cmd, binary: false)
  out, err, st = Open3.capture3(*cmd, binmode: binary)
  abort("#{cmd.first} failed: #{err}") unless st.success?
  out
end

full_w, full_h = run('identify', '-format', '%w %h', image).split.map(&:to_i)
sample_w = [opts[:sample], full_w].min
scale = full_w.to_f / sample_w

# One shell-out gets us raw 8-bit RGB triples, which is all the analysis needs.
raw = run('convert', image, '-resize', "#{sample_w}x", '-depth', '8',
          '-colorspace', 'sRGB', 'RGB:-', binary: true)
bytes = raw.bytes
sample_h = bytes.length / 3 / sample_w
abort('could not read pixels') if sample_h.zero?

THRESHOLDS = { 'light' => 190, 'dark' => 80, 'warm' => 110 }.freeze
thr = opts[:threshold] || THRESHOLDS[opts[:mode]]

# Build the mask as one boolean per pixel, plus the row and column tallies
# we actually care about. Doing it in a single pass keeps this comfortable
# in plain Ruby: at 600px wide that is a few hundred thousand pixels.
mask = Array.new(sample_h) { Array.new(sample_w, false) }
row_hits = Array.new(sample_h, 0)
col_hits = Array.new(sample_w, 0)

sample_h.times do |y|
  base = y * sample_w * 3
  row = mask[y]
  sample_w.times do |x|
    i = base + x * 3
    r = bytes[i]; g = bytes[i + 1]; b = bytes[i + 2]
    hit =
      case opts[:mode]
      when 'light' then [r, g, b].min > thr && ([r, g, b].max - [r, g, b].min) < 60
      when 'dark'  then r + g + b < thr * 3
      else              r + g + b > thr * 3 && r > b + 25
      end
    next unless hit

    row[x] = true
    row_hits[y] += 1
    col_hits[x] += 1
  end
end

# The threshold is a fraction of the DENSEST row and column, not of the
# image's width and height. That matters: a solid pale card fills most of a
# row, but a line of thin white type fills only a few percent of one, so an
# absolute threshold finds the card and misses the type entirely. A relative
# one adapts to both while still rejecting scattered highlights.
def bounds(col_hits, row_hits, coverage)
  cmax = col_hits.max.to_f
  rmax = row_hits.max.to_f
  return nil if cmax.zero? || rmax.zero?

  cols = (0...col_hits.size).select { |i| col_hits[i] > cmax * coverage }
  rows = (0...row_hits.size).select { |i| row_hits[i] > rmax * coverage }
  return nil if cols.empty? || rows.empty?

  [cols.first, rows.first, cols.last, rows.last]
end

box = bounds(col_hits, row_hits, opts[:coverage])
abort('nothing matched - try another --mode or a lower --coverage/--threshold') unless box

up = ->(v) { (v * scale).round }
sx0, sy0, sx1, sy1 = box.map(&up)

puts format('image   %dx%d  (analysed at %dx%d)', full_w, full_h, sample_w, sample_h)
puts format('subject %d,%d,%d,%d   (%dx%d)', sx0, sy0, sx1, sy1, sx1 - sx0, sy1 - sy0)
puts format('        pass as --subject %d,%d,%d,%d', sx0, sy0, sx1, sy1)

# Ink inside the subject matters more than the subject's own edge: a crop may
# trim a sign's paper border harmlessly while clipping the lettering is a real
# defect. Report both so you can decide which belongs in --subject.
bx0, by0, bx1, by1 = box
bw = bx1 - bx0
bh = by1 - by0
ix0 = bx0 + (bw * opts[:inset]).to_i
ix1 = bx1 - (bw * opts[:inset]).to_i
iy0 = by0 + (bh * opts[:inset]).to_i
iy1 = by1 - (bh * opts[:inset]).to_i

if ix1 > ix0 && iy1 > iy0
  ink_rows = Array.new(sample_h, 0)
  ink_cols = Array.new(sample_w, 0)
  (iy0..iy1).each do |y|
    base = y * sample_w * 3
    (ix0..ix1).each do |x|
      i = base + x * 3
      sum = bytes[i] + bytes[i + 1] + bytes[i + 2]
      ink = opts[:mode] == 'dark' ? sum > 600 : sum < 240
      next unless ink

      ink_rows[y] += 1
      ink_cols[x] += 1
    end
  end
  ib = bounds(ink_cols, ink_rows, 0.01)
  if ib
    puts format('ink     %d,%d,%d,%d   (what must not be clipped)',
                *ib.map(&up))
  end
end

cols = 64
rows = [1, (cols * sample_h.to_f / sample_w / 2).round].max
puts "\nsketch (# subject, + edge, : inside the box, . background):"
rows.times do |r|
  y0 = r * sample_h / rows
  y1 = [(r + 1) * sample_h / rows, sample_h].min
  line = +'  '
  cols.times do |c|
    x0 = c * sample_w / cols
    x1 = [(c + 1) * sample_w / cols, sample_w].min
    hits = 0
    total = 0
    (y0...y1).each do |y|
      (x0...x1).each do |x|
        hits += 1 if mask[y][x]
        total += 1
      end
    end
    dense = total.zero? ? 0.0 : hits.to_f / total
    inside = x0 >= bx0 && x1 <= bx1 && y0 >= by0 && y1 <= by1
    line << (dense > 0.5 ? '#' : dense > 0.1 ? '+' : inside ? ':' : '.')
  end
  puts line
end
puts "\nIf the box does not match what you see, measure by eye instead."
