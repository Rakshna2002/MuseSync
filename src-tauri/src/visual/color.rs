/// Album-art colour extraction: finds dominant hues and builds a pleasant palette.
use image::DynamicImage;

/// Default palette used when there is no artwork (violet / teal / pink).
pub fn default_palette() -> Vec<String> {
    vec![
        "#7c5cff".to_string(),
        "#19e3c0".to_string(),
        "#ff5fa2".to_string(),
    ]
}

/// Fallback accent used when there is no usable artwork.
pub fn default_accent() -> String {
    "#7c5cff".to_string()
}

/// Summary of the opaque pixels in a small cover image. Used to tell monochrome
/// art (which gets a luminous neutral) from missing/transparent art.
fn image_ink_stats(img: &DynamicImage) -> (bool, f32, f32) {
    let small = img.thumbnail(32, 32).to_rgba8();
    let mut opaque = 0u32;
    let mut lum_sum = 0.0f32;
    let mut max_sat = 0.0f32;
    for px in small.pixels() {
        let [r, g, b, a] = px.0;
        if a < 128 {
            continue;
        }
        opaque += 1;
        let hsv = rgb_to_hsv(r, g, b);
        if hsv.s > max_sat {
            max_sat = hsv.s;
        }
        let rf = r as f32 / 255.0;
        let gf = g as f32 / 255.0;
        let bf = b as f32 / 255.0;
        lum_sum += 0.2126 * rf + 0.7152 * gf + 0.0722 * bf;
    }
    if opaque == 0 {
        (false, 0.0, 0.0)
    } else {
        (true, lum_sum / opaque as f32, max_sat)
    }
}

/// Luminous neutral derived from the cover's average brightness. A black cover
/// lifts to a soft light grey; a white cover stays near white.
fn neutral_accent(avg_lum: f32) -> String {
    let v = (0.62 + avg_lum.clamp(0.0, 1.0) * 0.3).clamp(0.66, 0.93);
    let g = (v * 255.0).round().clamp(0.0, 255.0) as u8;
    to_hex((g, g, g))
}

fn hex_to_hsv(hex: &str) -> Option<Hsv> {
    if hex.len() != 7 || !hex.starts_with('#') {
        return None;
    }
    let r = u8::from_str_radix(&hex[1..3], 16).ok()?;
    let g = u8::from_str_radix(&hex[3..5], 16).ok()?;
    let b = u8::from_str_radix(&hex[5..7], 16).ok()?;
    Some(rgb_to_hsv(r, g, b))
}

#[derive(Clone, Copy, Debug)]
struct AccentPixel {
    r: f32,
    g: f32,
    b: f32,
    sat: f32,
    val: f32,
}

fn center_distance(p: &AccentPixel, c: &[f32; 3]) -> f32 {
    let dr = p.r - c[0];
    let dg = p.g - c[1];
    let db = p.b - c[2];
    dr * dr + dg * dg + db * db
}

/// Pick one dominant accent colour from artwork for the Line.
///
/// The image is downsampled, then nearly black, nearly white and transparent
/// pixels are ignored. Remaining pixels are clustered in RGB space with
/// deterministic k-means (k = 4). Clusters are weighted by population and
/// saturation so a vivid subject wins over a large dull background. Opaque
/// monochrome art gets a luminous neutral from its own brightness; only
/// unusable/transparent art falls back to the brand accent. The frontend later
/// raises lightness until the colour meets a 4.5:1 contrast target.
pub fn dominant_accent_from_image(img: &DynamicImage) -> String {
    let (has_opaque, avg_lum, _) = image_ink_stats(img);
    if !has_opaque {
        return default_accent();
    }
    let small = img.thumbnail(36, 36).to_rgba8();
    let mut points: Vec<AccentPixel> = Vec::with_capacity(36 * 36);
    let mut max_sat = 0.0f32;

    for px in small.pixels() {
        let [r8, g8, b8, a8] = px.0;
        if a8 < 128 {
            continue;
        }
        let (r, g, b) = (r8 as f32 / 255.0, g8 as f32 / 255.0, b8 as f32 / 255.0);
        // Skip pixels whose channels are all below 5% or above 95%.
        if (r < 0.05 && g < 0.05 && b < 0.05) || (r > 0.95 && g > 0.95 && b > 0.95) {
            continue;
        }
        let hsv = rgb_to_hsv(r8, g8, b8);
        if hsv.s > max_sat {
            max_sat = hsv.s;
        }
        points.push(AccentPixel {
            r,
            g,
            b,
            sat: hsv.s,
            val: hsv.v,
        });
    }

    // Effectively grayscale artwork gets a luminous neutral from the cover
    // itself instead of an unrelated brand hue.
    if points.is_empty() || max_sat < 0.08 {
        return neutral_accent(avg_lum);
    }

    let k = 4usize.min(points.len());
    let mut centers: Vec<[f32; 3]> = Vec::with_capacity(k);

    // Deterministic seeding: the most vivid pixel first, then farthest-point
    // seeding weighted by saturation. No random number generator is used.
    let first = points
        .iter()
        .enumerate()
        .max_by(|(_, a), (_, b)| {
            let sa = a.sat * (0.35 + a.val);
            let sb = b.sat * (0.35 + b.val);
            sa.partial_cmp(&sb).unwrap_or(std::cmp::Ordering::Equal)
        })
        .map(|(i, _)| i)
        .unwrap_or(0);
    centers.push([points[first].r, points[first].g, points[first].b]);
    while centers.len() < k {
        let mut best_i = 0usize;
        let mut best_score = -1.0f32;
        for (i, p) in points.iter().enumerate() {
            let mut nearest = f32::MAX;
            for c in &centers {
                let d = center_distance(p, c);
                if d < nearest {
                    nearest = d;
                }
            }
            let score = nearest * (0.4 + p.sat);
            if score > best_score {
                best_score = score;
                best_i = i;
            }
        }
        centers.push([points[best_i].r, points[best_i].g, points[best_i].b]);
    }

    let mut membership = vec![0usize; points.len()];
    for _ in 0..10 {
        let mut changed = false;
        for (i, p) in points.iter().enumerate() {
            let mut best = 0usize;
            let mut best_d = f32::MAX;
            for (m, c) in centers.iter().enumerate() {
                let d = center_distance(p, c);
                if d < best_d {
                    best_d = d;
                    best = m;
                }
            }
            if membership[i] != best {
                membership[i] = best;
                changed = true;
            }
        }

        let mut sums = [[0.0f32; 3]; 4];
        let mut weights = [0.0f32; 4];
        for (i, p) in points.iter().enumerate() {
            let m = membership[i];
            let w = 0.2 + p.sat * 1.2;
            sums[m][0] += p.r * w;
            sums[m][1] += p.g * w;
            sums[m][2] += p.b * w;
            weights[m] += w;
        }
        for m in 0..centers.len() {
            if weights[m] > 1e-6 {
                centers[m] = [
                    sums[m][0] / weights[m],
                    sums[m][1] / weights[m],
                    sums[m][2] / weights[m],
                ];
            }
        }
        if !changed {
            break;
        }
    }

    // Pick the most populous cluster (weighted slightly by saturation).
    let mut cluster_weights = vec![0.0f32; centers.len()];
    for (i, p) in points.iter().enumerate() {
        cluster_weights[membership[i]] += 0.2 + p.sat * 1.2;
    }
    let mut best = 0usize;
    for m in 1..centers.len() {
        if cluster_weights[m] > cluster_weights[best] {
            best = m;
        }
    }
    let c = centers[best];
    let rgb = (
        (c[0] * 255.0).round().clamp(0.0, 255.0) as u8,
        (c[1] * 255.0).round().clamp(0.0, 255.0) as u8,
        (c[2] * 255.0).round().clamp(0.0, 255.0) as u8,
    );
    to_hex(rgb)
}

#[derive(Clone, Copy, Debug)]
struct Hsv {
    h: f32, // 0..360
    s: f32, // 0..1
    v: f32, // 0..1
}

fn rgb_to_hsv(r: u8, g: u8, b: u8) -> Hsv {
    let rf = r as f32 / 255.0;
    let gf = g as f32 / 255.0;
    let bf = b as f32 / 255.0;
    let max = rf.max(gf).max(bf);
    let min = rf.min(gf).min(bf);
    let d = max - min;
    let mut h = if d == 0.0 {
        0.0
    } else if max == rf {
        60.0 * (((gf - bf) / d) % 6.0)
    } else if max == gf {
        60.0 * ((bf - rf) / d + 2.0)
    } else {
        60.0 * ((rf - gf) / d + 4.0)
    };
    if h < 0.0 {
        h += 360.0;
    }
    let s = if max == 0.0 { 0.0 } else { d / max };
    Hsv { h, s, v: max }
}

fn hsv_to_rgb(h: f32, s: f32, v: f32) -> (u8, u8, u8) {
    let h = ((h % 360.0) + 360.0) % 360.0;
    let c = v * s;
    let x = c * (1.0 - ((h / 60.0) % 2.0 - 1.0).abs());
    let m = v - c;
    let (r, g, b) = if h < 60.0 {
        (c, x, 0.0)
    } else if h < 120.0 {
        (x, c, 0.0)
    } else if h < 180.0 {
        (0.0, c, x)
    } else if h < 240.0 {
        (0.0, x, c)
    } else if h < 300.0 {
        (x, 0.0, c)
    } else {
        (c, 0.0, x)
    };
    (
        ((r + m) * 255.0).round().clamp(0.0, 255.0) as u8,
        ((g + m) * 255.0).round().clamp(0.0, 255.0) as u8,
        ((b + m) * 255.0).round().clamp(0.0, 255.0) as u8,
    )
}

pub fn to_hex(rgb: (u8, u8, u8)) -> String {
    format!("#{:02x}{:02x}{:02x}", rgb.0, rgb.1, rgb.2)
}

fn hue_distance(a: f32, b: f32) -> f32 {
    let d = (a - b).abs() % 360.0;
    d.min(360.0 - d)
}

/// Build a palette from a small image. Always returns three readable hex colours.
pub fn palette_from_image(img: &DynamicImage) -> Vec<String> {
    let small = img.thumbnail(32, 32).to_rgb8();
    let mut buckets = [0.0f32; 24];
    let mut weight = [0.0f32; 24];
    let mut sat_sum = [0.0f32; 24];
    let mut val_sum = [0.0f32; 24];
    let mut total = 0.0f32;

    for px in small.pixels() {
        let hsv = rgb_to_hsv(px[0], px[1], px[2]);
        // Ignore near-black and near-white pixels.
        if hsv.v < 0.08 || hsv.v > 0.97 {
            continue;
        }
        let idx = ((hsv.h / 15.0).floor() as usize).min(23);
        let w = (0.15 + hsv.s) * (0.2 + hsv.v);
        buckets[idx] += w;
        weight[idx] += 1.0;
        sat_sum[idx] += hsv.s;
        val_sum[idx] += hsv.v;
        total += w;
    }

    if total <= 1e-4 {
        return default_palette();
    }

    // Pick the strongest hue bucket.
    let mut best = 0usize;
    for i in 1..24 {
        if buckets[i] > buckets[best] {
            best = i;
        }
    }
    let n = weight[best].max(1.0);
    let dom_h = (best as f32 + 0.5) * 15.0;
    let dom_s = (sat_sum[best] / n).clamp(0.25, 1.0);
    let dom_v = (val_sum[best] / n).clamp(0.25, 1.0);

    // Second colour: strongest bucket that is at least 40 degrees away in hue.
    let mut second: Option<usize> = None;
    for i in 0..24 {
        if hue_distance((i as f32 + 0.5) * 15.0, dom_h) < 40.0 {
            continue;
        }
        if buckets[i] > 0.5 && second.map(|s| buckets[i] > buckets[s]).unwrap_or(true) {
            second = Some(i);
        }
    }
    let (c1, c2, c3) = match second {
        Some(s) => {
            let sn = weight[s].max(1.0);
            let h2 = (s as f32 + 0.5) * 15.0;
            let s2 = (sat_sum[s] / sn).clamp(0.25, 1.0);
            // Third: complementary accent of the dominant hue.
            let h3 = dom_h + 180.0;
            (
                tone(dom_h, dom_s, dom_v),
                tone(h2, s2, dom_v.max(0.5)),
                tone(h3, dom_s * 0.85, 0.62),
            )
        }
        None => {
            // Monochrome art: build an analogous + complementary palette.
            (
                tone(dom_h, dom_s, dom_v.max(0.55)),
                tone(dom_h + 32.0, (dom_s * 0.9).max(0.3), 0.6),
                tone(dom_h + 180.0, (dom_s * 0.8).max(0.3), 0.6),
            )
        }
    };
    vec![to_hex(c1), to_hex(c2), to_hex(c3)]
}

/// Two cover swatches for the Colour Stage background. The first keeps the
/// dominant cover hue; the second is a clearly separate hue from the same cover
/// or an analogous tone of that hue when the cover is nearly one colour.
/// Monochrome covers return two neutral greys, never the brand palette.
/// An unusable or fully transparent image returns an empty vector so the stage
/// can use an honest configured-colour fallback.
pub fn stage_palette_from_image(img: &DynamicImage) -> Vec<String> {
    let (has_opaque, avg_lum, max_sat) = image_ink_stats(img);
    if !has_opaque {
        return Vec::new();
    }
    if max_sat < 0.10 {
        let a = neutral_accent(avg_lum);
        let v = ((0.62 + avg_lum.clamp(0.0, 1.0) * 0.3).clamp(0.66, 0.93) * 0.82 * 255.0).round() as u8;
        return vec![a, to_hex((v, v, v))];
    }

    let accent = dominant_accent_from_image(img);
    let accent_hsv = hex_to_hsv(&accent).unwrap_or(Hsv { h: 0.0, s: 0.0, v: 0.8 });

    // Find the strongest distinct hue still present in the cover.
    let small = img.thumbnail(32, 32).to_rgba8();
    let mut buckets = [0.0f32; 24];
    let mut sat_sum = [0.0f32; 24];
    let mut val_sum = [0.0f32; 24];
    let mut count = [0.0f32; 24];
    let mut total = 0.0f32;
    for px in small.pixels() {
        let [r, g, b, a] = px.0;
        if a < 128 {
            continue;
        }
        let hsv = rgb_to_hsv(r, g, b);
        // Only colourful, non-black pixels can act as the second cover hue.
        if hsv.s < 0.12 || hsv.v < 0.06 {
            continue;
        }
        let idx = ((hsv.h / 15.0).floor() as usize).min(23);
        let w = 1.0 + hsv.s * 1.5;
        buckets[idx] += w;
        sat_sum[idx] += hsv.s;
        val_sum[idx] += hsv.v;
        count[idx] += 1.0;
        total += w;
    }
    let mut second: Option<usize> = None;
    for i in 0..24 {
        let h = (i as f32 + 0.5) * 15.0;
        if hue_distance(h, accent_hsv.h) < 25.0 || buckets[i] < 0.02 * total.max(1.0) {
            continue;
        }
        if second.map(|s| buckets[i] > buckets[s]).unwrap_or(true) {
            second = Some(i);
        }
    }

    let second_hex = match second {
        Some(s) => {
            let n = count[s].max(1.0);
            let h = (s as f32 + 0.5) * 15.0;
            let sat = (sat_sum[s] / n * 0.9 + 0.08).clamp(0.45, 0.9);
            let val = (val_sum[s] / n * 0.85 + 0.08).clamp(0.45, 0.9);
            to_hex(hsv_to_rgb(h, sat, val))
        }
        None => {
            // Nearly single-hue cover: use an analogous tone of the same hue.
            let sat = (accent_hsv.s * 0.85 + 0.08).clamp(0.45, 0.9);
            let val = (accent_hsv.v * 0.85 + 0.06).clamp(0.45, 0.88);
            to_hex(hsv_to_rgb(accent_hsv.h + 28.0, sat, val))
        }
    };
    vec![accent, second_hex]
}

/// Keep saturation and brightness in a pleasant, readable range for glow effects.
fn tone(h: f32, s: f32, v: f32) -> (u8, u8, u8) {
    let s = s.clamp(0.45, 0.9);
    let v = (v.clamp(0.3, 1.0) * 0.55 + 0.35).clamp(0.5, 0.86);
    hsv_to_rgb(h, s, v)
}

#[cfg(test)]
mod tests {
    use super::*;
    use image::{Rgb, RgbImage, Rgba, RgbaImage};

    fn solid(r: u8, g: u8, b: u8) -> DynamicImage {
        DynamicImage::ImageRgb8(RgbImage::from_pixel(16, 16, Rgb([r, g, b])))
    }

    fn hue_of(hex: &str) -> f32 {
        let r = u8::from_str_radix(&hex[1..3], 16).unwrap();
        let g = u8::from_str_radix(&hex[3..5], 16).unwrap();
        let b = u8::from_str_radix(&hex[5..7], 16).unwrap();
        rgb_to_hsv(r, g, b).h
    }

    #[test]
    fn red_artwork_gives_red_palette() {
        let p = palette_from_image(&solid(220, 30, 30));
        assert_eq!(p.len(), 3);
        let h = hue_of(&p[0]);
        assert!(h < 20.0 || h > 340.0, "hue {h}");
        for c in &p {
            assert!(c.starts_with('#') && c.len() == 7);
        }
    }

    #[test]
    fn blue_artwork_gives_blue_palette() {
        let p = palette_from_image(&solid(30, 60, 220));
        let h = hue_of(&p[0]);
        assert!((200.0..250.0).contains(&h), "hue {h}");
    }

    #[test]
    fn black_artwork_falls_back_to_default() {
        let p = palette_from_image(&solid(0, 0, 0));
        assert_eq!(p, default_palette());
    }

    fn accent_hue(hex: &str) -> f32 {
        let r = u8::from_str_radix(&hex[1..3], 16).unwrap();
        let g = u8::from_str_radix(&hex[3..5], 16).unwrap();
        let b = u8::from_str_radix(&hex[5..7], 16).unwrap();
        rgb_to_hsv(r, g, b).h
    }

    #[test]
    fn accent_uses_the_most_populous_vivid_cluster() {
        let mut img = RgbImage::new(20, 20);
        for (x, _, p) in img.enumerate_pixels_mut() {
            *p = if x < 14 { Rgb([220, 30, 30]) } else { Rgb([30, 60, 220]) };
        }
        let accent = dominant_accent_from_image(&DynamicImage::ImageRgb8(img));
        let h = accent_hue(&accent);
        assert!(h < 20.0 || h > 340.0, "hue {h}");

        let mut blue = RgbImage::new(20, 20);
        for (x, _, p) in blue.enumerate_pixels_mut() {
            *p = if x < 17 { Rgb([30, 60, 220]) } else { Rgb([220, 30, 30]) };
        }
        let h_blue = accent_hue(&dominant_accent_from_image(&DynamicImage::ImageRgb8(blue)));
        assert!((200.0..250.0).contains(&h_blue), "hue {h_blue}");
    }

    #[test]
    fn accent_uses_luminous_neutral_for_opaque_monochrome_and_falls_back_for_transparent_art() {
        for (r, g, b) in [(0u8, 0u8, 0u8), (10, 10, 10), (255, 255, 255), (250, 250, 250)] {
            let accent = dominant_accent_from_image(&solid(r, g, b));
            let hsv = hex_to_hsv(&accent).unwrap();
            assert!(hsv.s < 0.03, "rgb {r},{g},{b} should be neutral, got {accent}");
            assert!(hsv.v >= 0.65, "rgb {r},{g},{b} should be luminous, got {accent}");
        }
        let clear = DynamicImage::ImageRgba8(RgbaImage::from_pixel(8, 8, Rgba([220, 30, 30, 0])));
        assert_eq!(dominant_accent_from_image(&clear), default_accent());
    }

    #[test]
    fn accent_uses_luminous_neutral_from_grayscale_art_brightness() {
        let dark = solid(90, 90, 90);
        let light = solid(190, 190, 190);
        let a_dark = dominant_accent_from_image(&dark);
        let a_light = dominant_accent_from_image(&light);
        for hex in [&a_dark, &a_light] {
            let hsv = hex_to_hsv(hex).unwrap();
            assert!(hsv.s < 0.03, "not neutral: {hex}");
            assert!(hsv.v >= 0.65, "not luminous: {hex}");
        }
        assert_ne!(a_dark, a_light);
        let v_dark = hex_to_hsv(&a_dark).unwrap().v;
        let v_light = hex_to_hsv(&a_light).unwrap().v;
        assert!(v_light > v_dark);
    }

    #[test]
    fn stage_palette_keeps_red_gold_teal_blue_and_neutral_identities() {
        let cases: [((u8, u8, u8), &str, bool); 5] = [
            ((210, 35, 35), "red", false),
            ((225, 175, 35), "gold", false),
            ((25, 165, 155), "teal", false),
            ((35, 80, 210), "blue", false),
            ((120, 120, 120), "grey", true),
        ];
        for ((r, g, b), name, neutral) in cases {
            let p = stage_palette_from_image(&solid(r, g, b));
            assert_eq!(p.len(), 2, "{name}");
            for c in &p {
                assert!(c.starts_with('#') && c.len() == 7, "{name}: {c}");
            }
            let hsv0 = hex_to_hsv(&p[0]).unwrap();
            let hsv_src = rgb_to_hsv(r, g, b);
            if neutral {
                assert!(hsv0.s < 0.03, "{name} should stay neutral: {}", p[0]);
                assert!(hsv0.v > 0.25, "{name} stage field should not be black");
            } else {
                assert!(hue_distance(hsv0.h, hsv_src.h) < 20.0, "{name}: leading hue changed");
                assert!(hsv0.s > 0.25, "{name}: leading swatch lost colour");
                assert_ne!(p[0], p[1], "{name}: needs two swatches");
            }
        }
        let clear = DynamicImage::ImageRgba8(RgbaImage::from_pixel(8, 8, Rgba([200, 40, 40, 0])));
        assert!(stage_palette_from_image(&clear).is_empty());
    }

    #[test]
    fn stage_palette_uses_second_cover_hue_when_present() {
        let mut img = RgbImage::new(16, 16);
        for (x, _, p) in img.enumerate_pixels_mut() {
            *p = if x < 10 { Rgb([200, 40, 40]) } else { Rgb([30, 60, 210]) };
        }
        let p = stage_palette_from_image(&DynamicImage::ImageRgb8(img));
        assert_eq!(p.len(), 2);
        let h0 = hex_to_hsv(&p[0]).unwrap().h;
        let h1 = hex_to_hsv(&p[1]).unwrap().h;
        let h0_src = 0.0;
        let h1_src = 222.0;
        assert!(hue_distance(h0, h0_src) < 25.0, "first {h0}");
        assert!(hue_distance(h1, h1_src) < 35.0, "second {h1}");
    }

    #[test]
    fn accent_keeps_dark_coloured_hue_for_frontend_brightening() {
        let accent = dominant_accent_from_image(&solid(40, 10, 10));
        assert_ne!(accent, default_accent());
        let h = accent_hue(&accent);
        assert!(h < 20.0 || h > 340.0, "hue {h}");
    }

    #[test]
    fn stage_palette_handles_bright_gold_without_losing_its_hue() {
        let p = stage_palette_from_image(&solid(255, 205, 35));
        assert_eq!(p.len(), 2);
        let h = hex_to_hsv(&p[0]).unwrap().h;
        assert!((25.0..70.0).contains(&h), "golden hue {h}");
        assert_ne!(p[0], p[1]);
    }

    #[test]
    fn mixed_artwork_has_distinct_colours() {
        let mut img = RgbImage::new(16, 16);
        for (x, _, p) in img.enumerate_pixels_mut() {
            *p = if x < 8 { Rgb([200, 40, 40]) } else { Rgb([40, 180, 60]) };
        }
        let p = palette_from_image(&DynamicImage::ImageRgb8(img));
        assert_eq!(p.len(), 3);
        assert_ne!(p[0], p[1]);
        let d = hue_distance(hue_of(&p[0]), hue_of(&p[1]));
        assert!(d >= 40.0, "distance {d}");
    }
}
