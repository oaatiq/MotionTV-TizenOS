// Writes src/core/placeNames.ts: the names of the countries and languages a code of two or three
// letters stands for, in the languages Android MotionTV's PlaceNames asks Java for (SharedStart.kt):
// English, French, German, Italian, Spanish, Portuguese, Dutch, Turkish and Arabic. Each name is
// written as its folded words (foldedWords: no accents, lower case, one space between words), so
// the TV only compares them. The TV's browser has no Intl.DisplayNames before Chromium 81.
//
//   java tools/placenames/PlaceNames.java > src/core/placeNames.ts
//
// Java's own locale data stands in for Android's (both come from Unicode CLDR); the device's
// default locale, which Android adds as a tenth, is left out.
import java.text.Normalizer;
import java.util.*;

public class PlaceNames {
    static final Locale[] LANGUAGES = {
        Locale.ENGLISH, Locale.FRENCH, Locale.GERMAN, Locale.ITALIAN, new Locale("es"), new Locale("pt"),
        new Locale("nl"), new Locale("tr"), new Locale("ar")
    };

    static List<String> folded(String text) {
        String s = Normalizer.normalize(text, Normalizer.Form.NFD).replaceAll("\\p{M}+", "").toLowerCase(Locale.ROOT);
        List<String> out = new ArrayList<>();
        for (String w : s.split("[^\\p{L}\\p{N}]+")) if (!w.isEmpty()) out.add(w);
        return out;
    }

    static String names(String code, boolean country) {
        LinkedHashSet<String> names = new LinkedHashSet<>();
        for (Locale in : LANGUAGES) {
            String shown = country ? new Locale("", code).getDisplayCountry(in) : new Locale(code).getDisplayLanguage(in);
            List<String> words = folded(shown);
            // An unknown code is named by itself, which says nothing new.
            if (words.isEmpty() || (words.size() == 1 && words.get(0).equals(code.toLowerCase(Locale.ROOT)))) continue;
            names.add(String.join(" ", words));
        }
        return String.join("|", names);
    }

    static String quote(String s) {
        StringBuilder b = new StringBuilder("'");
        for (char c : s.toCharArray()) {
            if (c == '\'' || c == '\\') b.append('\\').append(c);
            else if (c < 0x20 || c == 0x7f) b.append(String.format("\\u%04x", (int) c));
            else b.append(c);
        }
        return b.append('\'').toString();
    }

    public static void main(String[] args) {
        StringBuilder countries = new StringBuilder();
        StringBuilder threes = new StringBuilder();
        for (String cc : new TreeSet<>(Arrays.asList(Locale.getISOCountries()))) {
            String n = names(cc, true);
            if (!n.isEmpty()) countries.append(cc.toLowerCase(Locale.ROOT)).append(':').append(n).append(';');
            String three;
            try { three = new Locale("", cc).getISO3Country(); } catch (MissingResourceException e) { three = ""; }
            if (!three.isEmpty()) threes.append(three.toLowerCase(Locale.ROOT)).append(cc.toLowerCase(Locale.ROOT));
        }
        StringBuilder languages = new StringBuilder();
        for (String ll : new TreeSet<>(Arrays.asList(Locale.getISOLanguages()))) {
            if (ll.length() != 2) continue;
            String n = names(ll, false);
            if (!n.isEmpty()) languages.append(ll).append(':').append(n).append(';');
        }
        System.setOut(new java.io.PrintStream(new java.io.FileOutputStream(java.io.FileDescriptor.out), true, java.nio.charset.StandardCharsets.UTF_8));
        System.out.println("// Made by tools/placenames/PlaceNames.java: do not edit. The names of countries and languages by");
        System.out.println("// their codes, as folded words, in the nine languages of Android MotionTV's PlaceNames (SharedStart.kt).");
        System.out.println("// \"code:name|name;\" for each code; THREE: three-letter country codes then their two letters.");
        System.out.println();
        System.out.println("export var COUNTRIES = " + quote(countries.toString()) + ";");
        System.out.println();
        System.out.println("export var LANGUAGES = " + quote(languages.toString()) + ";");
        System.out.println();
        System.out.println("export var THREE = " + quote(threes.toString()) + ";");
    }
}
