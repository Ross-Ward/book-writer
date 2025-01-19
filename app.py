import streamlit as st
import requests
import json
from datetime import datetime
from fpdf import FPDF
import os

def initialize_session_state():
    if 'current_page' not in st.session_state:
        st.session_state.current_page = 'main'
    if 'book_content' not in st.session_state:
        st.session_state.book_content = {}

def get_pixabay_image(api_key, query):
    url = f"https://pixabay.com/api/?key={api_key}&q={query}&image_type=photo"
    response = requests.get(url)
    if response.status_code == 200:
        data = response.json()
        if data['hits']:
            return data['hits'][0]['largeImageURL']
    return None

def generate_book_content(requirements):
    """
    Placeholder function for AI content generation.
    In a production environment, this would interface with AI models.
    """
    # This is where you'd implement calls to AI models
    content = {
        'title': requirements['title'],
        'chapters': [],
        'total_words': 0
    }
    
    words_per_chapter = requirements['total_words'] // requirements['num_chapters']
    
    for i in range(requirements['num_chapters']):
        chapter = {
            'title': f"Chapter {i+1}",
            'content': f"Generated content for chapter {i+1}...",
            'word_count': words_per_chapter
        }
        content['chapters'].append(chapter)
        content['total_words'] += words_per_chapter
    
    return content

def create_pdf(content, output_path):
    pdf = FPDF()
    pdf.add_page()
    pdf.set_font("Arial", size=12)
    
    # Add title
    pdf.set_font("Arial", 'B', 16)
    pdf.cell(200, 10, txt=content['title'], ln=1, align='C')
    
    # Add chapters
    pdf.set_font("Arial", size=12)
    for chapter in content['chapters']:
        pdf.add_page()
        pdf.set_font("Arial", 'B', 14)
        pdf.cell(200, 10, txt=chapter['title'], ln=1, align='L')
        pdf.set_font("Arial", size=12)
        pdf.multi_cell(0, 10, txt=chapter['content'])
    
    pdf.output(output_path)

def main():
    st.set_page_config(page_title="AI Book Generator", layout="wide")
    initialize_session_state()
    
    st.title("AI Book Generator")
    
    # Sidebar for navigation
    with st.sidebar:
        st.header("Navigation")
        page = st.radio("Go to", ["Main", "Book Settings", "Generate", "Download"])
        st.session_state.current_page = page.lower()
    
    # Book templates and their typical lengths
    book_templates = {
        "48 Laws of Power Style": {"min": 80000, "max": 100000, "chapters": 48},
        "The Prince Style": {"min": 40000, "max": 50000, "chapters": 26},
        "Modern Business Book": {"min": 50000, "max": 70000, "chapters": 12},
        "Self-Help Book": {"min": 40000, "max": 60000, "chapters": 10},
        "Novel": {"min": 70000, "max": 100000, "chapters": 20}
    }
    
    if st.session_state.current_page == 'main':
        st.header("Welcome to AI Book Generator")
        st.write("Create professional books and novels with AI assistance")
        
        template = st.selectbox("Choose your book template:", list(book_templates.keys()))
        if template:
            st.write(f"Typical word count: {book_templates[template]['min']} - {book_templates[template]['max']}")
            st.write(f"Recommended chapters: {book_templates[template]['chapters']}")
    
    elif st.session_state.current_page == 'book settings':
        st.header("Book Settings")
        
        col1, col2 = st.columns(2)
        
        with col1:
            title = st.text_input("Book Title")
            genre = st.selectbox("Genre", ["Business", "Self-Help", "Philosophy", "Fiction", "Non-Fiction"])
            template = st.selectbox("Writing Style Template", list(book_templates.keys()))
            
        with col2:
            word_count = st.slider("Total Words", 
                                 min_value=20000,
                                 max_value=150000,
                                 value=50000,
                                 step=1000)
            
            num_chapters = st.number_input("Number of Chapters",
                                         min_value=5,
                                         max_value=50,
                                         value=book_templates[template]["chapters"])
            
        st.session_state.book_content = {
            'title': title,
            'genre': genre,
            'template': template,
            'total_words': word_count,
            'num_chapters': num_chapters
        }
    
    elif st.session_state.current_page == 'generate':
        if not st.session_state.book_content:
            st.warning("Please configure your book settings first!")
            return
            
        st.header("Generate Your Book")
        st.write("Current Settings:")
        st.write(st.session_state.book_content)
        
        if st.button("Generate Book"):
            with st.spinner("Generating your book..."):
                content = generate_book_content(st.session_state.book_content)
                st.session_state.book_content['generated_content'] = content
                st.success("Book generated successfully!")
    
    elif st.session_state.current_page == 'download':
        if 'generated_content' not in st.session_state.book_content:
            st.warning("Please generate your book content first!")
            return
            
        st.header("Download Your Book")
        
        if st.button("Generate PDF"):
            with st.spinner("Creating PDF..."):
                output_path = "generated_book.pdf"
                create_pdf(st.session_state.book_content['generated_content'], output_path)
                
                with open(output_path, "rb") as pdf_file:
                    st.download_button(
                        label="Download PDF",
                        data=pdf_file,
                        file_name="generated_book.pdf",
                        mime="application/pdf"
                    )

if __name__ == "__main__":
    main()