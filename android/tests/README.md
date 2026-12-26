# Перевірки календаря і даних

Потрібні JDK 17+ і `org.json:json:20240303` лише для JVM-перевірок. APK використовує вбудований Android `org.json` і не включає цей JAR.

Із кореня проєкту:

```bash
curl -fL https://repo.maven.apache.org/maven2/org/json/json/20240303/json-20240303.jar -o /tmp/rozklad-json.jar
mkdir -p tests/build
java -m jdk.compiler/com.sun.tools.javac.Main -encoding UTF-8 \
  -cp /tmp/rozklad-json.jar -d tests/build \
  app/src/main/java/ua/rozklad/group1437/WidgetData.java tests/WidgetDataTest.java
java -ea -cp tests/build:/tmp/rozklad-json.jar \
  ua.rozklad.group1437.WidgetDataTest tests/fixtures
```

Очікуваний результат: `PASS: 52 calendar and feed checks`.

`fixtures/power.json` — знімок графіка від 06.11.2026; `fixtures/schedule.json` — знімок розкладу від 15.11.2026 із датами аудиторій ОНС. Це тестові дані для повторюваних перевірок; застосунок замість них завантажує актуальний розклад.
