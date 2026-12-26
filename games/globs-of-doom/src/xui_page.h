// The menu pages of the Toshi engine games: XUI "XUIB" version 5 files (big endian) inside .trb files.
// Enough of the format to change texts and positions and to add buttons to a page before the game parses it.
#pragma once

#include <array>
#include <cstdint>
#include <cstring>
#include <string>
#include <string_view>
#include <vector>

class XuiPage
{
public:
    // file must stay valid only during the call; false if it is not a page this class understands.
    bool load(const uint8_t *file, size_t available)
    {
        if (available < 80u || std::memcmp(file, "XUIB", 4) != 0 || be32(file + 4) != 5u)
            return false;
        const size_t size = be32(file + 14);
        if (size > available)
            return false;
        m_headerSize = std::memcmp(file + 20, "STRN", 4) == 0 ? 20u : 60u; // some have 40 bytes of counts
        m_header.assign(file, file + m_headerSize);
        const size_t count = be16(file + 18);
        for (size_t i = 0; i < count; ++i)
        {
            const uint8_t *entry = file + m_headerSize + i * 12u;
            const size_t offset = be32(entry + 4);
            const size_t length = be32(entry + 8);
            if (offset + length > size)
                return false;
            Section section;
            std::memcpy(section.tag.data(), entry, 4);
            section.data.assign(file + offset, file + offset + length);
            m_sections.push_back(std::move(section));
        }
        m_strings.assign(1, {}); // index 0 is "no text"
        const std::vector<uint8_t> &text = section("STRN");
        for (size_t at = 0; at + 2u <= text.size();)
        {
            const size_t length = be16(&text[at]);
            at += 2u;
            std::u16string value;
            for (size_t i = 0; i < length && at + 2u <= text.size(); ++i, at += 2u)
                value.push_back(static_cast<char16_t>(be16(&text[at])));
            m_strings.push_back(std::move(value));
        }
        return !section("DATA").empty();
    }

    std::vector<uint8_t> save()
    {
        std::vector<uint8_t> &text = section("STRN");
        text.clear();
        for (size_t i = 1; i < m_strings.size(); ++i)
        {
            append16(text, static_cast<uint32_t>(m_strings[i].size()));
            for (const char16_t c : m_strings[i])
                append16(text, c);
        }
        std::vector<uint8_t> file = m_header;
        size_t offset = m_headerSize + m_sections.size() * 12u;
        for (const Section &s : m_sections)
        {
            file.insert(file.end(), s.tag.begin(), s.tag.end());
            append32(file, static_cast<uint32_t>(offset));
            append32(file, static_cast<uint32_t>(s.data.size()));
            offset += s.data.size();
        }
        for (const Section &s : m_sections)
            file.insert(file.end(), s.data.begin(), s.data.end());
        put32(&file[14], static_cast<uint32_t>(file.size()));
        return file;
    }

    // 0 if the page does not have it.
    uint32_t find(std::u16string_view text) const
    {
        for (size_t i = 1; i < m_strings.size(); ++i)
            if (m_strings[i] == text)
                return static_cast<uint32_t>(i);
        return 0u;
    }

    uint32_t intern(std::u16string_view text)
    {
        if (const uint32_t index = find(text))
            return index;
        m_strings.emplace_back(text);
        return static_cast<uint32_t>(m_strings.size() - 1u);
    }

    struct Button
    {
        std::u16string_view name;
        float x, y, width, height;
        std::u16string_view visual;
        std::u16string_view up, down;
        std::u16string_view text;
    };

    // Changes the button called name; with addAfter, inserts a new one behind that button instead.
    bool setButton(const Button &button, std::u16string_view addAfter = {})
    {
        std::vector<uint8_t> &data = section("DATA");
        const size_t existing = buttonOffset(addAfter.empty() ? button.name : addAfter);
        if (existing == 0u)
            return false;
        const std::vector<uint8_t> copy(data.begin() + static_cast<ptrdiff_t>(existing), data.begin() + static_cast<ptrdiff_t>(existing + kButtonSize));
        size_t at = existing;
        if (!addAfter.empty())
        {
            // The siblings' count stands before the first of them; buttons follow the group that is their background.
            const size_t count = siblingCountOffset(existing);
            if (count == 0u)
                return false;
            at = existing + kButtonSize;
            data.insert(data.begin() + static_cast<ptrdiff_t>(at), copy.begin(), copy.end());
            put32(&data[count], be32(&data[count]) + 1u);
        }
        const uint32_t name = intern(button.name);
        const uint32_t visual = intern(button.visual);
        const uint32_t up = intern(button.up);
        const uint32_t down = intern(button.down);
        const uint32_t text = intern(button.text);
        const uint32_t position = addVector(button.x, button.y);
        const uint32_t pivot = addVector(button.width * 0.5f, button.height * 0.5f);
        uint8_t *record = &data[at];
        put16(record + 8, name);
        putFloat(record + 10, button.width);
        putFloat(record + 14, button.height);
        put32(record + 18, position);
        put32(record + 26, pivot);
        put16(record + 33, visual);
        put16(record + 35, up);
        put16(record + 37, down);
        put16(record + 39, text);
        return true;
    }

    // Moves a button without changing anything else.
    bool moveButton(std::u16string_view name, float x, float y)
    {
        const size_t at = buttonOffset(name);
        if (at == 0u)
            return false;
        const uint32_t position = addVector(x, y);
        put32(&section("DATA")[at + 18u], position);
        return true;
    }

private:
    // XuiButton with the ten properties every menu button of these games has: name, size, position, rotation, pivot;
    // visual, neighbours above and below, text.
    static constexpr size_t kButtonSize = 42u;

    struct Section
    {
        std::array<char, 4> tag{};
        std::vector<uint8_t> data;
    };

    static uint32_t be16(const uint8_t *p) { return static_cast<uint32_t>(p[0]) << 8 | p[1]; }
    static uint32_t be32(const uint8_t *p) { return be16(p) << 16 | be16(p + 2); }
    static void put16(uint8_t *p, uint32_t v)
    {
        p[0] = static_cast<uint8_t>(v >> 8);
        p[1] = static_cast<uint8_t>(v);
    }
    static void put32(uint8_t *p, uint32_t v)
    {
        put16(p, v >> 16);
        put16(p + 2, v & 0xffffu);
    }
    static void putFloat(uint8_t *p, float v)
    {
        uint32_t bits;
        std::memcpy(&bits, &v, 4);
        put32(p, bits);
    }
    static void append16(std::vector<uint8_t> &out, uint32_t v)
    {
        out.push_back(static_cast<uint8_t>(v >> 8));
        out.push_back(static_cast<uint8_t>(v));
    }
    static void append32(std::vector<uint8_t> &out, uint32_t v)
    {
        append16(out, v >> 16);
        append16(out, v & 0xffffu);
    }

    std::vector<uint8_t> &section(const char *tag)
    {
        for (Section &s : m_sections)
            if (std::memcmp(s.tag.data(), tag, 4) == 0)
                return s.data;
        static std::vector<uint8_t> none;
        none.clear();
        return none;
    }

    uint32_t addVector(float x, float y)
    {
        std::vector<uint8_t> &vectors = section("VECT");
        const uint32_t index = static_cast<uint32_t>(vectors.size() / 12u);
        vectors.resize(vectors.size() + 12u);
        putFloat(&vectors[index * 12u], x);
        putFloat(&vectors[index * 12u + 4u], y);
        return index;
    }

    size_t buttonOffset(std::u16string_view name)
    {
        const uint32_t type = find(u"XuiButton");
        const uint32_t id = find(name);
        const std::vector<uint8_t> &data = section("DATA");
        if (type == 0u || id == 0u)
            return 0u;
        for (size_t i = 4; i + kButtonSize <= data.size(); ++i)
        {
            const uint8_t *p = &data[i];
            if (be16(p) == type && p[2] == 1u && be16(p + 3) == 10u && p[5] == 0x2au && be16(p + 6) == 0x012fu &&
                be16(p + 8) == id && p[30] == 0x1au && be16(p + 31) == 0x01c2u)
                return i;
        }
        return 0u;
    }

    size_t siblingCountOffset(size_t button)
    {
        const uint32_t group = find(u"XuiGroup");
        const uint32_t background = find(u"SplatBG");
        const std::vector<uint8_t> &data = section("DATA");
        for (size_t i = button; i-- > 4u;)
            if (be16(&data[i]) == group && data[i + 5u] == 0x2au && be16(&data[i + 8u]) == background)
                return i - 4u;
        return 0u;
    }

    size_t m_headerSize = 0;
    std::vector<uint8_t> m_header;
    std::vector<Section> m_sections;
    std::vector<std::u16string> m_strings;
};
