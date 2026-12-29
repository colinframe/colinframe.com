#!/usr/bin/env ruby
# frozen_string_literal: true
#
# Fit a micropub cover upload to the shape the theme's crops want.
#
# Covers are rendered with `background-size: cover` into boxes whose aspect
# ratio runs from about 1.03:1 (the post hero on a 360px phone) to 2.28:1
# (the featured card at the top of the home page on desktop). A centred cover
# crop always keeps the middle, so what matters is whether the part of the
# picture that carries the meaning survives the widest and the narrowest box.
#
# Give --subject the box around that part and this prints the arithmetic,
# says whether it fits, and with --center trims dead frame off whichever edge
# is longer so the subject sits in the middle. That turns the crop into
# something it spends evenly on both edges instead of eating the subject on
# one.
#
#   fit_cover.rb SRC OUT [--width 2000] [--target-kb 160]
#                [--subject x0,y0,x1,y1] [--frame x0,y0,x1,y1]
#                [--center] [--force-center] [--dry-run]
#
# --subject is the part that must NOT be clipped - the lettering on a sign,
# the title type on a film still, the spine of a book jacket. Keep it tight.
# Passing the generous outline instead is the easy mistake, and it makes this
# tool tell you a fix is impossible when it is not: a cover crop is *supposed*
# to trim a sign's paper border, and judging that as failure hides the real
# question of whether the words survived.
#
# --frame is the optional generous outline. It is reported but never counts as
# a failure, which is what makes the two useful together: it tells you whether
# a reported trim is eating meaning or just border.
#
# Both are in SOURCE pixels, left,top,right,bottom. measure_subject.rb prints
# both a subject box and an ink box - the ink box is usually what belongs in
# --subject.
#
# On WEBP size: ImageMagick 6's `-quality` is a no-op for WEBP, so size is set
# with `webp:target-size` instead. That is no loss - the site convention is a
# weight (roughly 100-200 KB), not a quality number, so saying so directly is
# clearer than a setting that has to be calibrated per encoder. Measured
# against the two covers in images/posts, a 160 KB target lands within 1% of
# the files already published and within 0.03 of their mean per-channel
# difference from the source. Do not "fix" this back to -quality; it silently
# does nothing.

require 'optparse'
require 'open3'

# Measured off the built site at viewports 360-2560. Re-measure with
# check_crops.js if the card or hero CSS ever changes.
WIDEST_BOX = 2.28   # featured home card, desktop
NARROWEST_BOX = 1.03 # post hero, 360px phone

opts = { width: 2000, target_kb: 160 }
OptionParser.new do |o|
  o.banner = 'usage: fit_cover.rb SRC [OUT] [options]'
  o.on('--width PX', Integer, 'output width (default 2000)') { |v| opts[:width] = v }
  o.on('--target-kb KB', Integer, 'WEBP target size (default 160)') { |v| opts[:target_kb] = v }
  o.on('--subject BOX', 'x0,y0,x1,y1: the part that must NOT be clipped') { |v| opts[:subject] = v }
  o.on('--frame BOX', 'x0,y0,x1,y1: the generous outline, reported only') { |v| opts[:frame] = v }
  o.on('--center', 'trim dead frame so the subject sits centred; ' \
                   'does nothing if the subject already fits') { opts[:center] = true }
  o.on('--force-center', 'centre even when nothing needs fixing') { opts[:force] = true }
  o.on('--dry-run', 'report the arithmetic, write nothing') { opts[:dry] = true }
  o.on('-h', '--help') { puts o; exit }
end.parse!

src = ARGV.shift or abort('need a source image')
out = ARGV.shift

def run(*cmd)
  _, err, st = Open3.capture3(*cmd)
  abort("#{cmd.first} failed: #{err}") unless st.success?
end

def capture(*cmd)
  o, err, st = Open3.capture3(*cmd)
  abort("#{cmd.first} failed: #{err}") unless st.success?
  o
end

def parse_box(flag, raw)
  vals = raw.split(',').map { |v| Integer(v) }
  abort("#{flag} needs four numbers: x0,y0,x1,y1") unless vals.size == 4
  vals
rescue ArgumentError
  abort("#{flag} needs four whole numbers: x0,y0,x1,y1")
end

# Report whether `box` survives the extreme crops of a w x h cover. Returns
# [fits?, text] so the caller can decide whether a remedy is even needed.
def describe(label, box, w, h, kind: 'subject', advise: true)
  x0, y0, x1, y1 = box
  lines = [format('%s: %dx%d, %s%s %dx%d at (%d,%d)',
                  label, w, h, advise ? '' : 'frame, ', kind,
                  x1 - x0, y1 - y0, x0, y0)]

  # A box wider than the image crops top and bottom. The visible height is
  # w/ratio whatever the image height is, so this is the binding case.
  keep_h = w / WIDEST_BOX
  top = (h - keep_h) / 2.0
  bot = (h + keep_h) / 2.0
  slack_t = y0 - top
  slack_b = bot - y1
  ok_wide = slack_t >= 0 && slack_b >= 0
  lines << format('  widest crop (%s:1) keeps y %d-%d: %s',
                  WIDEST_BOX, top.round, bot.round,
                  if ok_wide
                    format('fits, %dpx to spare', [slack_t, slack_b].min.round)
                  else
                    format('%s by %dpx (top slack %+d, bottom slack %+d)',
                           advise ? 'CLIPS' : 'trimmed',
                           -[slack_t, slack_b].min.round,
                           slack_t.round, slack_b.round)
                  end)

  # A box narrower than the image crops the sides instead.
  keep_w = h * NARROWEST_BOX
  left = (w - keep_w) / 2.0
  right = (w + keep_w) / 2.0
  slack_l = x0 - left
  slack_r = right - x1
  ok_narrow = slack_l >= 0 && slack_r >= 0
  lines << format('  narrowest crop (%s:1) keeps x %d-%d: %s',
                  NARROWEST_BOX, left.round, right.round,
                  if ok_narrow
                    format('fits, %dpx to spare', [slack_l, slack_r].min.round)
                  else
                    format('%s by %dpx', advise ? 'CLIPS' : 'trimmed',
                           -[slack_l, slack_r].min.round)
                  end)

  if advise && !ok_wide
    lines << if slack_t + slack_b >= 0
               '  -> off centre, not too big: --center fixes this'
             else
               '  -> taller than any centred crop can hold, so recentring ' \
               'cannot fix it. Either accept the trim (fine if this is the ' \
               'generous outline rather than the part that carries the ' \
               'meaning - check you passed the right box) or compose onto a ' \
               'wider canvas; see SKILL.md.'
             end
  end
  [ok_wide && ok_narrow, lines.join("\n")]
end

w0, h0 = capture('identify', '-format', '%w %h', src).split.map(&:to_i)
src_bytes = File.size(src)
puts format('source: %dx%d  %s B  ratio %.3f',
            w0, h0, src_bytes.to_s.reverse.scan(/\d{1,3}/).join(',').reverse,
            w0.to_f / h0)

abort('--frame only makes sense alongside --subject') if opts[:frame] && !opts[:subject]

subject = opts[:subject] && parse_box('--subject', opts[:subject])
frame = opts[:frame] && parse_box('--frame', opts[:frame])
crop_top = 0
crop_h = h0

if subject
  scale = opts[:width].to_f / w0
  out_h = (h0 * scale).round
  already_fits, text = describe('as-is', subject.map { |v| (v * scale).round },
                                opts[:width], out_h)
  puts text
  if frame
    _, ftext = describe('as-is', frame.map { |v| (v * scale).round },
                        opts[:width], out_h, kind: 'outline', advise: false)
    puts ftext
  end

  # Centring is a remedy for an off-centre subject, not something to apply by
  # reflex. On a cover that already survives both extremes it equalises
  # margins the crop was never going to reach, shrinking the canvas and
  # sometimes breaking the other constraint in the process. So it declines
  # unless there is a defect to fix.
  if opts[:center] && already_fits && !opts[:force]
    puts "\ncentring: skipped - the subject already survives both extremes, " \
         'so there is nothing to fix and trimming would only shrink the ' \
         'frame. Pass --force-center to override.'
  elsif opts[:center]
    top_margin = subject[1]
    bottom_margin = h0 - subject[3]
    shift = 0
    if top_margin > bottom_margin
      cut = top_margin - bottom_margin
      crop_top = cut
      crop_h = h0 - cut
      shift = -cut
      puts format("\ncentring: trimming %dpx off the TOP", cut)
    elsif bottom_margin > top_margin
      cut = bottom_margin - top_margin
      crop_h = h0 - cut
      puts format("\ncentring: trimming %dpx off the BOTTOM", cut)
    else
      puts "\ncentring: already centred, nothing to trim"
    end
    subject = [subject[0], subject[1] + shift, subject[2], subject[3] + shift]
    frame = [frame[0], frame[1] + shift, frame[2], frame[3] + shift] if frame

    scale = opts[:width].to_f / w0
    out_h = (crop_h * scale).round
    _, text = describe('after', subject.map { |v| (v * scale).round },
                       opts[:width], out_h)
    puts text
    if frame
      _, ftext = describe('after', frame.map { |v| (v * scale).round },
                          opts[:width], out_h, kind: 'outline', advise: false)
      puts ftext
    end
  end
end

out_w = opts[:width]
out_h = (crop_h * out_w.to_f / w0).round
puts format("\noutput: %dx%d", out_w, out_h)

if opts[:dry] || out.nil?
  puts '(dry run, nothing written)'
  exit
end

cmd = ['convert', src]
cmd += ['-crop', format('%dx%d+0+%d', w0, crop_h, crop_top), '+repage'] if crop_h != h0
cmd += ['-resize', "#{out_w}x", '-colorspace', 'sRGB']
cmd += ['-define', "webp:target-size=#{opts[:target_kb] * 1000}"] if File.extname(out).downcase == '.webp'
cmd << out
run(*cmd)

size = File.size(out)
puts format('wrote %s  %s B  (%.1f%% of source)', out,
            size.to_s.reverse.scan(/\d{1,3}/).join(',').reverse,
            100.0 * size / src_bytes)
