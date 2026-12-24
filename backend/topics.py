"""Derive a round topic label and one representative emoji from its words.

Round boundaries move when the learner switches between 5, 10 and 20 words per
round, so a round's label cannot be stored in the dataset. Instead each round's
actual slice is classified here: every word votes for the topic whose keywords
it matches, and the winning topic supplies a short label (in the dataset's
language) and an emoji for the round tile.

The keyword lists are deliberately about vocabulary that really appears in the
two A1 datasets (English 549, German 578); anything unmatched falls back to a
neutral "Mixed words" tile instead of inventing a topic.
"""
from __future__ import annotations

import re
from typing import Iterable

_ARTICLES = {
    "de": {
        "der", "die", "das", "den", "dem", "des",
        "ein", "eine", "einen", "einem", "einer", "kein", "keine",
    },
    "en": {"the", "a", "an"},
}

# Each topic: emoji, labels per language, and comma-separated keyword phrases.
_TOPICS: list[dict] = [
    {
        "id": "greetings",
        "emoji": "👋",
        "en": "Greetings & politeness",
        "de": "Begrüßung & Höflichkeit",
        "keys": {
            "en": "hello, hi, goodbye, bye, good morning, good afternoon, good evening, "
                  "good night, thank you, thanks, thank, please, sorry, welcome, ok, yes, no, "
                  "mr, mrs, miss, excuse me",
            "de": "hallo, tschüss, guten morgen, guten tag, guten abend, gute nacht, danke, "
                  "bitte, entschuldigung, willkommen, ja, nein",
        },
    },
    {
        "id": "identity",
        "emoji": "🆔",
        "en": "Personal information",
        "de": "Persönliche Informationen",
        "keys": {
            "en": "name, first name, last name, age, address, birthday, birthdate, passport, "
                  "phone number, single, married, signature, salutation, information, "
                  "question, answer",
            "de": "vorname, familienname, name, alter, anrede, geburtsjahr, geburtsort, sprache, "
                  "ausweis, pass, papiere, geboren, heiraten, heißen, adresse, postleitzahl, "
                  "vorwahl, information, unterschrift, familienstand",
        },
    },
    {
        "id": "people",
        "emoji": "👥",
        "en": "People",
        "de": "Menschen",
        "keys": {
            "en": "person, people, adult, man, woman, boy, girl, mr, mrs, miss, baby, "
                  "neighbour, neighbor, stranger",
            "de": "person, mensch, leute, mann, frau, junge, mädchen, kind, baby, herr, "
                  "damen, nachbar",
        },
    },
    {
        "id": "family",
        "emoji": "👨‍👩‍👧",
        "en": "Family & friends",
        "de": "Familie & Freunde",
        "keys": {
            "en": "family, father, mother, parent, dad, mom, brother, sister, child, son, "
                  "daughter, husband, wife, baby, boy, girl, friend, boyfriend, girlfriend",
            "de": "familie, vater, mutter, eltern, bruder, schwester, geschwister, sohn, "
                  "tochter, junge, kind, baby, freund",
        },
    },
    {
        "id": "relatives",
        "emoji": "👵",
        "en": "Relatives",
        "de": "Verwandtschaft",
        "keys": {
            "en": "grandmother, grandfather, grandparent, grandchild, grandpa, grandma, aunt, "
                  "uncle, niece, nephew, cousin",
            "de": "großmutter, großvater, großeltern, oma, opa, enkel, tante, onkel, "
                  "cousine, cousin, nichte, neffe",
        },
    },
    {
        "id": "drinks",
        "emoji": "☕",
        "en": "Drinks",
        "de": "Getränke",
        "keys": {
            "en": "water, milk, coffee, tea, juice, beer, wine, drink, chocolate milk, "
                  "thirsty, thirst",
            "de": "wasser, milch, kaffee, tee, saft, bier, wein, getränk, trinken, durst, "
                  "café, lokal",
        },
    },
    {
        "id": "food",
        "emoji": "🍽️",
        "en": "Food & eating",
        "de": "Essen",
        "keys": {
            "en": "food, eat, apple, banana, bread, cheese, butter, egg, meat, fish, chicken, "
                  "vegetable, cucumber, potato, onion, tomato, carrot, pepper, fruit, orange, "
                  "grape, peach, lemon, rice, soup, salad, pizza, sandwich, cake, cookie, "
                  "honey, jam, sugar, salt, meal, dish, ice cream, chocolate, breakfast, lunch, "
                  "dinner, cook, hungry, appetite",
            "de": "essen, apfel, banane, birne, kartoffel, tomate, gemüse, obst, brot, brötchen, "
                  "butter, ei, fleisch, fisch, hähnchen, kuchen, reis, schinken, salz, öl, "
                  "lebensmittel, hunger, appetit, speisekarte, frühstück, frühstücken, "
                  "schmecken, kochen, speise, lecker, bitter",
        },
    },
    {
        "id": "restaurant",
        "emoji": "🍴",
        "en": "Restaurant & café",
        "de": "Restaurant & Café",
        "keys": {
            "en": "restaurant, cafe, café, menu, waiter, waitress, waiter's",
            "de": "restaurant, café, lokal, speisekarte, kellner, bedienung",
        },
    },
    {
        "id": "home",
        "emoji": "🏠",
        "en": "Home & rooms",
        "de": "Wohnen",
        "keys": {
            "en": "home, house, apartment, floor, door, window, wall, room, roof, ceiling, "
                  "living room, dining room, kitchen, bedroom, bathroom, garden, upstairs, "
                  "downstairs, closet, elevator, yard, rent, landlord, balcony, toilet, shower, "
                  "light, key",
            "de": "wohnung, haus, apartment, aufzug, balkon, raum, zimmer, küche, bad, dusche, "
                  "toilette, stock, miete, mieten, vermieten, vermieter, garten, wohnen, "
                  "schlüssel, licht",
        },
    },
    {
        "id": "objects",
        "emoji": "🛋️",
        "en": "Furniture & objects",
        "de": "Möbel & Dinge",
        "keys": {
            "en": "desk, chair, table, sofa, bed, cabinet, refrigerator, stove, spoon, fork, "
                  "knife, plate, glass, bottle, cup, soap, brush, toothbrush, pillow, "
                  "trash can, box, thing, bag, ticket, map, umbrella",
            "de": "bett, kühlschrank, flasche, herd, schrank, sofa, tisch, glas, gepäck, "
                  "fahrkarte, schlüssel, plan, karte, formular, automat, feuer",
        },
    },
    {
        "id": "calendar",
        "emoji": "📅",
        "en": "Months & seasons",
        "de": "Monate & Jahreszeiten",
        "keys": {
            "en": "january, february, march, april, may, june, july, august, september, "
                  "october, november, december, season, spring, summer, fall, autumn, winter",
            "de": "januar, februar, märz, april, mai, juni, juli, august, september, oktober, "
                  "november, dezember, jahreszeiten, frühling, frühjahr, sommer, herbst, winter",
        },
    },
    {
        "id": "travel",
        "emoji": "🧳",
        "en": "Travel & appointments",
        "de": "Reisen & Termine",
        "keys": {
            "en": "travel, trip, journey, holiday, vacation, appointment, plan, booking, "
                  "departure, arrival, luggage, suitcase, schedule, timetable, "
                  "check in, check out",
            "de": "reise, reisen, urlaub, termin, ankunft, abfahrt, anschluss, ausgang, "
                  "anfang, schluss, flug, buchen, einchecken",
        },
    },
    {
        "id": "general",
        "emoji": "📦",
        "en": "General words",
        "de": "Allgemeine Wörter",
        "keys": {
            "en": "thing, things, stuff, matter, problem, reason, idea, example, result, "
                  "end, middle, part, order, size, weight, luck, group, card, information, "
                  "machine, fire, life, mistake, repair, entry, view, form",
            "de": "eintritt, blick, teil, automat, formular, fehler, leben, feuer, reparatur, "
                  "maschine, mitte, ordnung, problem, wort, zoll, lied, auskunft, beispiel, "
                  "ende, ergebnis, gewicht, glück, gruppe, größe, karte, rauchen",
        },
    },
    {
        "id": "time",
        "emoji": "⏰",
        "en": "Days & time",
        "de": "Zeit & Woche",
        "keys": {
            "en": "year, time, date, day, hour, o'clock, minute, second, morning, afternoon, "
                  "evening, night, clock, half, next",
            "de": "jahr, uhr, warten, sekunde, minute, stunde, moment, tageszeiten, morgen, "
                  "vormittag, nachmittag, abend, nacht, zeit, dauern, datum",
        },
    },
    {
        "id": "weekdays",
        "emoji": "📆",
        "en": "Week & weekdays",
        "de": "Woche & Wochentage",
        "keys": {
            "en": "week, weekend, monday, tuesday, wednesday, thursday, friday, saturday, "
                  "sunday, weekday",
            "de": "woche, wochentag, wochenende, montag, dienstag, mittwoch, donnerstag, "
                  "freitag, samstag, sonntag",
        },
    },
    {
        "id": "body",
        "emoji": "🙋",
        "en": "Body",
        "de": "Körper",
        "keys": {
            "en": "body, hand, arm, foot, leg, knee, back, stomach, hair, neck, shoulder, "
                  "finger, thumb, skin, blood",
            "de": "körper, hand, arm, fuß, bein, knie, rücken, bauch, haar, hals, schulter, "
                  "finger, daumen, haut, blut",
        },
    },
    {
        "id": "face",
        "emoji": "👤",
        "en": "Face & head",
        "de": "Gesicht & Kopf",
        "keys": {
            "en": "face, head, eye, nose, ear, cheek, chin, mouth, tooth, lip, beard",
            "de": "gesicht, kopf, auge, nase, ohr, wange, kinn, mund, zahn, lippe, bart",
        },
    },
    {
        "id": "health",
        "emoji": "🏥",
        "en": "Health",
        "de": "Gesundheit",
        "keys": {
            "en": "doctor, dentist, nurse, hospital, medicine, sick, ill, pain, healthy",
            "de": "arzt, doktor, praxis, krankenhaus, medikament, krank, schmerz, gesund",
        },
    },
    {
        "id": "feelings",
        "emoji": "😊",
        "en": "Feelings",
        "de": "Gefühle",
        "keys": {
            "en": "happy, sad, angry, excited, fine, hungry, thirsty, tired, love, like, hate, "
                  "feel, enjoy, afraid, proud, surprised, ready",
            "de": "freuen, lieben, böse, glücklich, gefallen, müde, hunger, durst, lecker, "
                  "zufrieden, traurig, froh",
        },
    },
    {
        "id": "colors",
        "emoji": "🎨",
        "en": "Colors",
        "de": "Farben",
        "keys": {
            "en": "color, black, white, grey, gray, brown, blue, red, yellow, green, orange, "
                  "pink, purple",
            "de": "farbe, schwarz, weiß, grau, braun, blau, rot, gelb, grün, orange, lila, rosa",
        },
    },
    {
        "id": "animals",
        "emoji": "🐾",
        "en": "Animals",
        "de": "Tiere",
        "keys": {
            "en": "animal, cat, dog, horse, sheep, cow, pig, lion, rabbit, mouse, snake, fish, "
                  "elephant, bird, chicken, donkey",
            "de": "tier, hund, katze, pferd, kuh, schwein, schaf, vogel, fisch, maus, löwe, esel",
        },
    },
    {
        "id": "jobs",
        "emoji": "💼",
        "en": "Jobs & work",
        "de": "Arbeit & Berufe",
        "keys": {
            "en": "job, work, doctor, dentist, nurse, teacher, engineer, actor, actress, "
                  "police officer, waiter, waitress, driver, police, boss, colleague, company, "
                  "workplace, earn, unemployed, office, worker, profession, salary",
            "de": "arbeit, beruf, job, arbeitsplatz, firma, arzt, beamte, chef, doktor, kollege, "
                  "hausfrau, hausmann, lehrer, reiseführer, arbeiten, fahrer, arbeitslos, "
                  "verdienen, polizei",
        },
    },
    {
        "id": "clothes",
        "emoji": "👕",
        "en": "Clothes",
        "de": "Kleidung",
        "keys": {
            "en": "clothes, shirt, t-shirt, pants, dress, skirt, coat, jacket, jeans, sweater, "
                  "suit, tie, hat, purse, shoe, boot, sock, pajamas, underwear, swimsuit, wear",
            "de": "kleidung, hemd, t-shirt, hose, kleid, rock, mantel, jacke, jeans, pullover, "
                  "anzug, krawatte, hut, schuh, stiefel, socke, schlafanzug, unterwäsche",
        },
    },
    {
        "id": "shopping",
        "emoji": "🛒",
        "en": "Shopping & money",
        "de": "Einkaufen & Geld",
        "keys": {
            "en": "money, shop, store, price, offer, credit card, bill, cash desk, kiosk, "
                  "customer, salesman, buy, sell, cost, pay, order, bank account, cheap, "
                  "expensive",
            "de": "geschäft, laden, preis, angebot, geld, kreditkarte, rechnung, kasse, kiosk, "
                  "kunde, verkäufer, kaufen, verkaufen, kosten, einkaufen, bezahlen, bestellen, "
                  "zahlen, überweisen, konto, billig, günstig, teuer, bar",
        },
    },
    {
        "id": "transport",
        "emoji": "🚌",
        "en": "Transport",
        "de": "Verkehr & Fahrzeuge",
        "keys": {
            "en": "car, motorcycle, bus, truck, train, taxi, subway, airplane, helicopter, "
                  "ship, boat, ticket, van, station, airport, train station, bicycle, drive, "
                  "fly, travel, ride, arrive, bike",
            "de": "auto, fahrrad, bus, haltestelle, taxi, bahnhof, gleis, bahn, s-bahn, "
                  "straßenbahn, zug, autobahn, flugzeug, flughafen, lkw, rad, fliegen, fahren, "
                  "einsteigen, aussteigen, ankommen, ticket, reisen, fahrkarte",
        },
    },
    {
        "id": "places",
        "emoji": "🏙️",
        "en": "Places & city",
        "de": "Orte & Stadt",
        "keys": {
            "en": "city, town, street, bank, hospital, movie theater, supermarket, post office, "
                  "bench, museum, park, hotel, police, place, outside, corner, world, sight, "
                  "square, station",
            "de": "stadt, dorf, bank, disco, kindergarten, kino, hotel, rezeption, praxis, "
                  "schwimmbad, platz, ecke, sehenswürdigkeit, ort, bäckerei, welt, stelle, "
                  "reisebüro, straße, klasse, ausflug",
        },
    },
    {
        "id": "school",
        "emoji": "🎓",
        "en": "School & study",
        "de": "Schule & Lernen",
        "keys": {
            "en": "school, college, university, preschool, classroom, student, book, notebook, "
                  "pen, pencil, eraser, marker, homework, history, language, science, class, "
                  "study, learn, teach, explain, fill, plan, prepare",
            "de": "schule, kindergarten, klasse, student, buch, heft, kugelschreiber, bleistift, "
                  "papier, sprache, geschichte, wissenschaft, unterricht, lernen, studieren, "
                  "erklären, plan",
        },
    },
    {
        "id": "tech",
        "emoji": "💻",
        "en": "Technology & media",
        "de": "Technik & Medien",
        "keys": {
            "en": "phone, phone number, computer, printer, television, internet, email, "
                  "newspaper, magazine, film, movie, photo, picture, camera, radio, screen",
            "de": "handy, telefon, computer, drucker, bild, internet, e-mail, zeitung, film, "
                  "foto, fernsehen, prospekt, anzeige",
        },
    },
    {
        "id": "communication",
        "emoji": "💬",
        "en": "Communication",
        "de": "Kommunikation",
        "keys": {
            "en": "call, speak, say, tell, ask, answer, talk, letter, email, message, "
                  "conversation, introduce, spell, explain, send, receive, sender, recipient",
            "de": "sprechen, sagen, bekommen, erklären, anruf, brief, e-mail, gespräch, "
                  "absender, empfänger, schicken, telefonieren, besetzt, anklicken, durchsage, "
                  "ansage, anzeige, prospekt, unterschreiben",
        },
    },
    {
        "id": "opinion",
        "emoji": "💭",
        "en": "Thinking & wanting",
        "de": "Denken & Wollen",
        "keys": {
            "en": "think, know, believe, want, would like, like, love, hate, feel, need, can, "
                  "must, hope, prefer, understand",
            "de": "glauben, möchten, mögen, wollen, kennen, gefallen, können, müssen, brauchen, "
                  "hoffen, verstehen, denken, wissen",
        },
    },
    {
        "id": "movement",
        "emoji": "🚶",
        "en": "Movement",
        "de": "Bewegung",
        "keys": {
            "en": "walk, run, go, come, sit, fall, jump, stand, swim, fly, drive, ride, travel, "
                  "get on, get off, arrive, turn, stop, start",
            "de": "laufen, gehen, kommen, stehen, sitzen, liegen, fliegen, fahren, schwimmen, "
                  "wandern, einsteigen, aussteigen, ankommen, reisen, aufstehen, stellen, "
                  "setzen, drehen",
        },
    },
    {
        "id": "routine",
        "emoji": "🛁",
        "en": "Daily routine",
        "de": "Alltag",
        "keys": {
            "en": "wake up, sleep, wash, shower, bathe, eat, drink, cook, rest, clean, dress, "
                  "get up",
            "de": "aufstehen, schlafen, duschen, baden, waschen, kochen, essen, trinken, "
                  "frühstücken, ausruhen, putzen",
        },
    },
    {
        "id": "sports",
        "emoji": "⚽",
        "en": "Sports & hobbies",
        "de": "Sport & Hobby",
        "keys": {
            "en": "sport, soccer, volleyball, tennis, swimming, hiking, bicycle, game, "
                  "video game, hobby, club, dance, play, swim, hike, visit",
            "de": "sport, verein, tanzen, schwimmen, spielen, wandern, besichtigen, freizeit, "
                  "fußball, hobby, spiel",
        },
    },
    {
        "id": "music",
        "emoji": "🎵",
        "en": "Music & film",
        "de": "Musik & Film",
        "keys": {
            "en": "music, guitar, piano, violin, movie, film, cinema, song, theater, art",
            "de": "musik, gitarre, klavier, geige, film, kino, lied, theater, kunst",
        },
    },
    {
        "id": "celebration",
        "emoji": "🎉",
        "en": "Celebrations",
        "de": "Feste & Feiern",
        "keys": {
            "en": "party, gift, birthday, wedding, invite, celebrate, congratulate, guest, "
                  "invitation, feast, holiday",
            "de": "feier, gast, geschenk, glückwunsch, hochzeit, party, einladung, einladen, "
                  "feiern, gratulieren, geburtstag, fest",
        },
    },
    {
        "id": "nature",
        "emoji": "🌳",
        "en": "Nature & weather",
        "de": "Natur & Wetter",
        "keys": {
            "en": "nature, sun, moon, earth, sky, river, sea, mountain, beach, forest, island, "
                  "star, tree, flower, weather, sunny, cloud, cloudy, rain, rainy, snowy, ice, "
                  "fire, wind, degree, hot, cold",
            "de": "natur, sonne, mond, erde, himmel, fluss, see, meer, berg, strand, wald, "
                  "insel, stern, baum, blume, wetter, sonnig, wolke, wolkig, regen, regnen, "
                  "schnee, eis, feuer, wind, grad, heiß, kalt, scheinen",
        },
    },
    {
        "id": "nationality",
        "emoji": "🌍",
        "en": "Countries & nationalities",
        "de": "Länder & Nationalitäten",
        "keys": {
            "en": "asia, asian, europe, european, africa, african, continent, nationality, "
                  "country",
            "de": "asien, europäer, europa, afrika, nationalität, land, norden, süden, osten, "
                  "westen",
        },
    },
    {
        "id": "prepositions",
        "emoji": "🗺️",
        "en": "Prepositions",
        "de": "Präpositionen",
        "keys": {
            "en": "at, in, on, below, above, across, near, between, next to, behind, with, to, "
                  "over, under, of, from, for, against, without, since, about, around, before, "
                  "after",
            "de": "ab, an, auf, aus, bei, bis, durch, für, gegen, in, mit, nach, ohne, seit, "
                  "über, um, unter, von, vor, zu, zwischen, neben, hinter",
        },
    },
    {
        "id": "pronouns",
        "emoji": "🔤",
        "en": "Pronouns & articles",
        "de": "Pronomen & Artikel",
        "keys": {
            "en": "i, you, he, she, it, we, they, me, him, her, us, them, my, your, his, their, "
                  "our, this, that, these, those, some, all, another, both, each",
            "de": "ich, du, er, sie, es, wir, ihr, mein, dein, unser, euer, mich, dich, ihn, "
                  "uns, mir, dir, ihm, ihnen, dies, all, kein, ein",
        },
    },
    {
        "id": "questions",
        "emoji": "❓",
        "en": "Questions",
        "de": "Fragen",
        "keys": {
            "en": "what, who, where, when, why, how, which, how much",
            "de": "wer, was, wo, wohin, woher, wann, wie, warum, wie viel",
        },
    },
    {
        "id": "adverbs",
        "emoji": "🔠",
        "en": "Small adverbs",
        "de": "Adverbien",
        "keys": {
            "en": "very, much, many, more, most, also, only, perhaps, rather, alone, together, "
                  "gladly, else, really, of course, too, almost, about, again, so",
            "de": "leider, lieber, nur, vielleicht, weiter, zurück, zusammen, allein, viel, gern, "
                  "mehr, meist, sehr, auch, so, also, circa, fast, kaum, doch, schon",
        },
    },
    {
        "id": "timewords",
        "emoji": "⏳",
        "en": "Time words",
        "de": "Zeitwörter",
        "keys": {
            "en": "always, never, usually, often, sometimes, now, soon, too, again, before, "
                  "after, then, later, early, late, today, yesterday, tomorrow, immediately, "
                  "currently, already, still, long, earlier",
            "de": "spät, später, bald, gerade, jetzt, zurzeit, sofort, gestern, heute, morgen, "
                  "immer, oft, nie, lange, früher, damals, dann, zuerst",
        },
    },
    {
        "id": "placewords",
        "emoji": "📍",
        "en": "Place words",
        "de": "Ortsangaben",
        "keys": {
            "en": "here, there, outside, inside, upstairs, downstairs, left, right, back, far, "
                  "straight ahead, everywhere, somewhere, home",
            "de": "oben, unten, hier, dort, dorthin, draußen, geradeaus, hinten, links, rechts, "
                  "zurück, allein, zusammen, weit, daneben",
        },
    },
    {
        "id": "describing",
        "emoji": "✨",
        "en": "Describing words",
        "de": "Eigenschaften",
        "keys": {
            "en": "good, bad, high, low, big, small, heavy, light, expensive, cheap, old, new, "
                  "beautiful, ugly, clean, dirty, easy, difficult, fast, slow, different, same, "
                  "right, wrong, open, closed, true, false, rich, poor, sure, unsure, correct, "
                  "young, stupid, fat, thin, tall, short, smart, fine, ready, quiet, loud, long, "
                  "wide, narrow, clear, normal, male, female, possible, important, free, simple, "
                  "hot, cold, warm",
            "de": "gut, schlecht, ruhig, neu, billig, günstig, teuer, lustig, wunderbar, breit, "
                  "schmal, klar, normal, jung, alt, ledig, verheiratet, männlich, weiblich, "
                  "klein, groß, kurz, lang, falsch, richtig, schnell, langsam, laut, leise, "
                  "leicht, schwer, geöffnet, geschlossen, automatisch, eilig, fertig, fremd, "
                  "herzlich, kaputt, möglich, nächst, spät, weit, wichtig, gestorben, tot, best, "
                  "frei, einfach, gleich, müde, hoch, wenig, hell, dunkel, kulturell, gültig, "
                  "verboten, erleichtert",
        },
    },
    {
        "id": "verbs",
        "emoji": "🏃",
        "en": "Actions",
        "de": "Verben",
        "keys": {
            "en": "be, work, buy, sell, read, write, play, pay, rest, take, speak, spell, "
                  "dislike, add, call, create, cut, make, have, wear, clean, bring, give, find, "
                  "open, close, finish, build, do, get, introduce, let, choose, help, hear, "
                  "listen, see, look, watch, touch, talk, share, put, become, start, stop, "
                  "finish, use, need, want",
            "de": "sein, machen, fragen, antworten, kümmern, finden, suchen, werden, anfangen, "
                  "enden, benutzen, unterschreiben, leben, sehen, hören, helfen, brauchen, "
                  "müssen, abgeben, holen, besuchen, anmachen, ausmachen, riechen, arbeiten, "
                  "verdienen, feiern, gratulieren, einladen, kaufen, verkaufen, kosten, "
                  "bezahlen, bestellen, zahlen, überweisen, schicken, telefonieren, fernsehen, "
                  "bekommen, erklären",
        },
    },
]

_FALLBACK = {
    "emoji": "🗂️",
    "en": "Mixed words",
    "de": "Gemischte Wörter",
}

# Split each comma-separated phrase list once, at import time.
for _topic in _TOPICS:
    _topic["keys"] = {
        lang: tuple(phrase.strip() for phrase in raw.split(",") if phrase.strip())
        for lang, raw in _topic["keys"].items()
    }


def _variants(word: str, lang: str) -> list[str]:
    """Lowercase candidate forms of one vocabulary headword."""
    text = str(word).lower()
    text = re.sub(r"\([^)]*\)", " ", text)
    text = text.replace("…", " ")
    parts = [text]
    for slash in ("/", ","):
        if slash in text:
            parts.extend(part for part in text.split(slash) if part.strip())
    out: list[str] = []
    for part in parts:
        cleaned = re.sub(r"[^\wäöüß'’\- ]+", " ", part)
        cleaned = re.sub(r"\s+", " ", cleaned).strip()
        if not cleaned:
            continue
        tokens = cleaned.split()
        while tokens and tokens[0] in _ARTICLES[lang]:
            tokens.pop(0)
        if lang == "en" and tokens and tokens[0] == "to":
            tokens.pop(0)
        if lang == "de" and tokens and tokens[0] == "sich":
            tokens.pop(0)
        if not tokens:
            continue
        out.append(" ".join(tokens))
        out.extend(tokens)
    return out


# Extra emoji options per topic. Every glyph here is old enough to ship in the
# Windows Segoe UI Emoji font, so a tile never falls back to a .notdef box.
_ALTS: dict[str, tuple[str, ...]] = {
    "greetings": ("🙋", "💬"),
    "identity": ("📇", "📋"),
    "people": ("👨", "👩"),
    "family": ("👪", "🏡"),
    "relatives": ("👴", "🧓"),
    "drinks": ("🥤", "🍵"),
    "food": ("🍎", "🍞"),
    "restaurant": ("🍕", "🥗"),
    "home": ("🏡", "🚪"),
    "objects": ("🛏️", "🧹"),
    "calendar": ("🗓️", "🌦️"),
    "weekdays": ("🗓️", "📅"),
    "time": ("🕰️", "⏳"),
    "body": ("🦵", "💪"),
    "face": ("😀", "👀"),
    "health": ("💊", "🤒"),
    "feelings": ("😢", "😡"),
    "colors": ("🌈", "🖍️"),
    "animals": ("🐶", "🐱"),
    "jobs": ("👮", "🔧"),
    "clothes": ("👗", "👖"),
    "shopping": ("💰", "🛍️"),
    "transport": ("🚗", "🚆"),
    "places": ("🏘️", "🌆"),
    "school": ("📚", "✏️"),
    "tech": ("📱", "📺"),
    "communication": ("🗣️", "✉️"),
    "opinion": ("🤔", "💡"),
    "movement": ("🏃", "🚴"),
    "routine": ("🧼", "🛏️"),
    "sports": ("🏀", "🎾"),
    "music": ("🎸", "🎬"),
    "celebration": ("🎁", "🎂"),
    "nature": ("🌿", "☀️"),
    "nationality": ("🌎", "🌏"),
    "prepositions": ("📍", "➡️"),
    "pronouns": ("🔡", "📝"),
    "questions": ("❔", "🤷"),
    "adverbs": ("🔡", "⚡"),
    "timewords": ("⌛", "🕒"),
    "placewords": ("⬆️", "↔️"),
    "describing": ("🏷️", "📏"),
    "verbs": ("✅", "🔁"),
    "mixed": ("🧩", "🎲"),
    "travel": ("✈️", "🗺️"),
    "general": ("🗃️", "📋"),
    "syllabus_basics": ("📗", "🎒"),
    "syllabus_everyday": ("📅", "🎈"),
    "syllabus_themes": ("🗺️", "🐾"),
    "syllabus_grammar": ("📝", "🔤"),
}

# Topics whose keywords are mostly function words are too noisy to read out of
# example sentences (every sentence contains "in", "the", "and" ...).
_SENTENCE_SKIP = {"prepositions", "pronouns", "questions", "adverbs", "timewords", "placewords"}

# German dataset tail entries are syllabus category names ("Monate und
# Jahreszeiten", "Gebräuchliche Adjektive"), not vocabulary. Identify them and
# label the round as the part of the course outline it summarises.
_SYLLABUS = {
    "basics": ("Grüße", "Grundlagen", "Persönliche Informationen", "Familie und Freunde",
               "Essen und Getränke", "Körper und Gesundheit", "Heim", "Schule und Bildung",
               "Woche", "Zutaten", "Zahlen", "Alltag"),
    "everyday": ("Monate und Jahreszeiten", "Zeit", "Orte", "Hobbys und Unterhaltung",
                 "Nummer", "Kommunikation und Medien", "Kauf", "Gedanken und Gefühle",
                 "Farben", "Anlässe und Feiern"),
    "themes": ("Natur und Wetter", "Fahrzeuge und Transport", "Jobs und Berufe",
               "Objekte und Geräte", "Nationalität", "Tiere", "Pronomen und Determinatoren",
               "Präpositionen", "Adjektive der Qualität"),
    "grammar": ("Gebräuchliche Adjektive", "Gegenteilige Adjektive", "Gemeinsame Verben",
                "Alltag und Alltagshandlungen", "Wichtige Substantive",
                "Gebräuchliche Substantive", "Adverbien der Zeit", "Gebräuchliche Adverbien",
                "Adverbien des Ortes"),
}

_SYLLABUS_LABEL = {
    "basics": {"de": "Grundlagen", "en": "Course basics", "emoji": "🌱"},
    "everyday": {"de": "Alltagsthemen", "en": "Everyday topics", "emoji": "🗂️"},
    "themes": {"de": "Themenwortschatz", "en": "Theme vocabulary", "emoji": "📚"},
    "grammar": {"de": "Grammatik & Handlungen", "en": "Grammar & actions", "emoji": "🧠"},
}


def _topic_for_word(word: str, lang: str) -> tuple[int, int]:
    """Return (topic index, score) for one word; index -1 means no match."""
    variants = _variants(word, lang)
    if not variants:
        return -1, 0
    joined = " ".join(variants)
    best_index, best_score = -1, 0
    for index, topic in enumerate(_TOPICS):
        score = 0
        for key in topic["keys"].get(lang, ()):
            if key in variants:
                score += len(key) + 4
            elif " " in key and re.search(rf"(^| ){re.escape(key)}( |$)", joined):
                score += len(key) + 2
            elif lang == "de" and " " not in key and len(key) >= 5:
                # German compounds ("Apfelsaft" contains "apfel").
                if any(key in variant for variant in variants if " " not in variant):
                    score += len(key)
        if score > best_score:
            best_index, best_score = index, score
    return best_index, best_score


def _topic_for_sentence(sentence: str, lang: str) -> tuple[int, int]:
    """Weaker context vote from the example sentence of one entry."""
    text = str(sentence or "").lower()
    if not text:
        return -1, 0
    best_index, best_score = -1, 0
    for index, topic in enumerate(_TOPICS):
        if topic["id"] in _SENTENCE_SKIP:
            continue
        score = 0
        for key in topic["keys"].get(lang, ()):
            # Cheap substring hit; only distinctive words are used here, so a
            # stray match inside a longer word is harmless for a context vote.
            if len(key) >= 5 and key in text:
                score += len(key)
        if score > best_score:
            best_index, best_score = index, score
    return best_index, best_score


def _emoji_for(index: int, avoid: set[str]) -> str:
    topic = _TOPICS[index]
    for emoji in (topic["emoji"], *_ALTS.get(topic["id"], ())):
        if emoji not in avoid:
            return emoji
    return topic["emoji"]


def _syllabus_topic(words: list[str], lang: str, avoid: set[str]) -> dict | None:
    """Labelled course-outline rounds in the German dataset tail."""
    if lang != "de" or len(words) < 5:
        return None
    no_article = sum(
        1 for word in words
        if not re.match(r"^(der|die|das|den|dem|ein|eine|einen|einem|einer)\b", str(word).strip().lower())
    )
    if no_article / len(words) < 0.8:
        return None
    text = " | ".join(str(word).lower() for word in words)
    hits = {
        group: sum(1 for cue in cues if cue.lower() in text)
        for group, cues in _SYLLABUS.items()
    }
    if sum(hits.values()) < 4:
        return None
    group = max(hits, key=hits.get)
    spec = _SYLLABUS_LABEL[group]
    emoji = spec["emoji"]
    if emoji in avoid:
        pool = {"basics": ("📗", "🎒"), "everyday": ("📅", "🎈"),
                "themes": ("🗺️", "🐾"), "grammar": ("📝", "🔤")}[group]
        emoji = next((alt for alt in pool if alt not in avoid), emoji)
    return {"topic": f"syllabus_{group}", "label": spec[lang], "emoji": emoji}


def _index_of(topic_id: str) -> int:
    for index, topic in enumerate(_TOPICS):
        if topic["id"] == topic_id:
            return index
    return -1


def describe_round(
    items: Iterable[object],
    lang: str = "de",
    avoid_emojis: Iterable[str] = (),
    avoid_topics: Iterable[str] = (),
) -> dict:
    """Pick a topic label and emoji matching this round's words and sentences.

    ``avoid_*`` carry the previous rounds' choices so two neighbouring rounds
    with different vocabulary never show the identical tile.
    """
    entries = list(items)
    words: list[str] = []
    sentences: list[str] = []
    for item in entries:
        if isinstance(item, dict):
            words.append(str(item.get("word") or ""))
            sentences.append(str(item.get("sentence") or ""))
        else:
            words.append(str(item))
    if not words:
        return {"topic": "mixed", "label": _FALLBACK[lang], "emoji": _FALLBACK["emoji"]}

    avoid_e = {str(value) for value in avoid_emojis if value}
    avoid_t = {str(value) for value in avoid_topics if value}

    syllabus = _syllabus_topic(words, lang, avoid_e)
    if syllabus:
        if syllabus["emoji"] not in avoid_e or syllabus["topic"] not in avoid_t:
            return syllabus

    counts: dict[int, float] = {}
    scores: dict[int, float] = {}
    for word in words:
        index, score = _topic_for_word(word, lang)
        if index < 0:
            continue
        counts[index] = counts.get(index, 0) + 1.0
        scores[index] = scores.get(index, 0) + score

    sentence_weight = 0.35
    for sentence in sentences:
        index, score = _topic_for_sentence(sentence, lang)
        if index < 0:
            continue
        counts[index] = counts.get(index, 0) + sentence_weight
        scores[index] = scores.get(index, 0) + score * 0.4

    denom = len(words) + sentence_weight * len(sentences)
    if not counts:
        return {"topic": "mixed", "label": _FALLBACK[lang], "emoji": _FALLBACK["emoji"]}

    ranked = sorted(
        counts.items(),
        key=lambda item: (-item[1], -scores.get(item[0], 0), item[0]),
    )
    top_count = ranked[0][1]

    # Rounds made almost entirely of English infinitives are action lists even
    # when a few verbs also fit a narrower topic ("to buy", "to pay").
    if lang == "en":
        infinitives = sum(1 for word in words if word.strip().lower().startswith("to "))
        verbs = _index_of("verbs")
        if infinitives / len(words) >= 0.5 and verbs >= 0:
            alt = next((count for index, count in ranked if index != verbs), 0)
            if alt / len(words) < 0.35:
                ranked = [(verbs, max(1.0, top_count))] + [
                    (index, count) for index, count in ranked if index != verbs
                ]
                top_count = ranked[0][1]

    # Prefer a different label for a neighbouring round, but only when another
    # topic is genuinely present in this slice (not a one-word coincidence).
    credible_alt = any(
        index != ranked[0][0] and count >= max(1.0, top_count * 0.55)
        for index, count in ranked
    )

    for index, count in ranked:
        coverage = count / denom
        if coverage < 0.35:
            continue
        emoji = _emoji_for(index, avoid_e)
        if emoji in avoid_e:
            continue
        if _TOPICS[index]["id"] in avoid_t and credible_alt:
            continue
        topic = _TOPICS[index]
        return {"topic": topic["id"], "label": topic[lang], "emoji": emoji}

    winner = ranked[0][0]
    topic = _TOPICS[winner]
    emoji = _emoji_for(winner, avoid_e)
    if emoji in avoid_e:
        emoji = next(
            (alt for alt in _ALTS.get(topic["id"], ()) if alt not in avoid_e),
            _FALLBACK["emoji"] if _FALLBACK["emoji"] not in avoid_e else topic["emoji"],
        )
    return {"topic": topic["id"], "label": topic[lang], "emoji": emoji}
